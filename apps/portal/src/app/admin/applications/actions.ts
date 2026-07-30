"use server";

import { dbAdmin } from "@playa-os/db/client";
import {
  applicationAuditLogs,
  applications,
  bookingLinks,
  commitments,
  interviewBookings,
  interviewers,
  interviewerWorkload,
  memberCampYears,
  memberCommitments,
  organizations,
  profiles,
} from "@playa-os/db/schema";
import { requireAdminContext, requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { sendBrevoEvent } from "@playa-os/portal-data/analytics/destinations/brevo";
import { getCampBranding } from "@playa-os/portal-data/config/camp";
import {
  type ApplicationStatus,
  assertApplicationProfileSync,
  assertValidProfileTransition,
  assertValidTransition,
  canApprove,
  canMarkInterviewComplete,
  canSendInterviewInvite,
  type ProfileStatus,
} from "@playa-os/portal-data/contracts";
import { syncMembersToContacts } from "@playa-os/portal-data/crowded/sync";
import { hasCampaignsIntegration } from "@playa-os/portal-data/email/providers/campaigns";
import { runWithCapGate } from "@playa-os/portal-data/gates/plan-limits";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { cancelInterviewBooking, createInterviewBooking } from "@playa-os/portal-data/scheduling/booking";
import { emitApplicationStatusChanged } from "@playa-os/portal-data/webhooks/emit";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, desc, eq, inArray, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { sendApplicantStatusEmail } from "./notifications";

const GIVEBUTTER_LINK = getCampBranding().givebutterUrl;
const CAMP_CAPACITY = parseInt(process.env.CAMP_CAPACITY || "0", 10); // 0 = no limit

interface ApplicationFilters {
  status?: string;
  search?: string;
  virginBurner?: boolean;
  hasReferral?: boolean;
}

export async function getApprovedCount() {
  const { orgId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  const result = await dbAdmin
    .select({ count: sql<number>`count(*)::int` })
    .from(applications)
    .where(and(eq(applications.orgId, orgId), eq(applications.year, currentYear), eq(applications.status, "approved")));

  return result[0]?.count ?? 0;
}

export async function checkCapacity(): Promise<{ atCapacity: boolean; current: number; limit: number }> {
  if (CAMP_CAPACITY <= 0) {
    return { atCapacity: false, current: 0, limit: 0 };
  }

  const current = await getApprovedCount();
  return {
    atCapacity: current >= CAMP_CAPACITY,
    current,
    limit: CAMP_CAPACITY,
  };
}

export async function getApplications(statusOrFilters?: string | ApplicationFilters) {
  const { orgId } = await requireOrgContext();

  // Normalize filters
  const filters: ApplicationFilters =
    typeof statusOrFilters === "string" ? { status: statusOrFilters } : statusOrFilters || {};

  const currentYear = new Date().getFullYear();

  const referredByProfile = alias(profiles, "referred_by_profile");

  const conditions: SQL[] = [eq(applications.orgId, orgId), eq(applications.year, currentYear)];

  if (filters.status && filters.status !== "all") {
    conditions.push(eq(applications.status, filters.status));
  }

  if (filters.virginBurner !== undefined) {
    conditions.push(eq(applications.burningManBefore, !filters.virginBurner));
  }

  if (filters.hasReferral !== undefined) {
    if (filters.hasReferral) {
      conditions.push(isNotNull(applications.referredByUserId));
    } else {
      conditions.push(isNull(applications.referredByUserId));
    }
  }

  const rows = await dbAdmin
    .select({
      application: applications,
      profile: {
        id: profiles.id,
        name: profiles.name,
        email: profiles.email,
        phone: profiles.phone,
      },
      referred_by: {
        id: referredByProfile.id,
        name: referredByProfile.name,
      },
    })
    .from(applications)
    .leftJoin(profiles, eq(applications.userId, profiles.id))
    .leftJoin(referredByProfile, eq(applications.referredByUserId, referredByProfile.id))
    .where(and(...conditions))
    .orderBy(desc(applications.createdAt));

  // Flatten to match the shape callers expect (application fields + profile/referred_by)
  const data = rows.map((row) => ({
    ...row.application,
    profile: row.profile,
    referred_by: row.referred_by,
  }));

  // Client-side search filter (for name/email)
  if (filters.search && data) {
    const searchLower = filters.search.toLowerCase();
    return data.filter((app) => {
      const profile = app.profile as { name?: string | null; email?: string } | null;
      return profile?.name?.toLowerCase().includes(searchLower) || profile?.email?.toLowerCase().includes(searchLower);
    });
  }

  return data;
}

export async function sendInterviewInvite(applicationId: string) {
  const { orgId, orgSlug, userId: actorUserId } = await requireOrgContext();

  const INBOUND_DOMAIN = getCampBranding().inboundDomain;
  let interviewerId: string | null = null;

  let txResult: {
    userId: string;
    profileName: string | null;
    profileEmail: string | null;
    assignedInterviewerId: string | null;
    bookingUrl: string | null;
    isManualScheduling: boolean;
    emailReplyTo: string | null;
    previousStatus: string;
  };
  try {
    txResult = await dbAdmin.transaction(async (tx) => {
      const [application] = await tx
        .select({
          userId: applications.userId,
          status: applications.status,
          assignedInterviewerId: applications.assignedInterviewerId,
        })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      if (!application) throw new Error("Application not found");

      const currentStatus = application.status as ApplicationStatus;
      const canInvite = canSendInterviewInvite(currentStatus);
      if (!canInvite.allowed) throw new Error(canInvite.reason ?? "Cannot send vibe check invite");
      assertValidTransition(currentStatus, "invite_sent");

      const [currentProfile] = await tx
        .select({ status: profiles.status })
        .from(profiles)
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));
      assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "invite_sent");

      // Get next interviewer if not already assigned (inside tx for consistency)
      interviewerId = application.assignedInterviewerId;
      if (!interviewerId) {
        const execResult = await tx.execute<{ interviewer_id: string }>(
          sql`SELECT get_next_interviewer() AS interviewer_id`,
        );
        interviewerId = execResult[0]?.interviewer_id ?? null;
      }

      // PLA-300 AC: "pending → invite_sent requires interviewer". If
      // auto-assignment failed (no active interviewers in the org), abort
      // — sending an invite with no interviewer would leave the applicant
      // with a generic booking URL pointing nowhere useful.
      if (!interviewerId) {
        throw new ValidationError("No active interviewers available");
      }

      let bookingUrl: string | null = `${orgOrigin(orgSlug)}/book/interview?applicationId=${applicationId}`;
      let isManualScheduling = false;
      let emailReplyTo: string | null = null;
      const [interviewer] = await tx
        .select({
          schedulingType: interviewers.schedulingType,
          externalSchedulingUrl: interviewers.externalSchedulingUrl,
        })
        .from(interviewers)
        .where(and(eq(interviewers.id, interviewerId), eq(interviewers.orgId, orgId)));

      if (interviewer?.schedulingType === "external" && interviewer.externalSchedulingUrl) {
        bookingUrl = interviewer.externalSchedulingUrl;
      } else if (interviewer?.schedulingType === "manual") {
        isManualScheduling = true;
        bookingUrl = null;
        emailReplyTo = `reply-${applicationId}@${INBOUND_DOMAIN}`;
      }

      await tx
        .update(applications)
        .set({
          status: "invite_sent",
          reviewedAt: new Date().toISOString(),
          assignedInterviewerId: interviewerId,
        })
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      await tx
        .update(profiles)
        .set({ status: "invite_sent" })
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));

      // Postcondition: application and profile statuses are in sync
      assertApplicationProfileSync("invite_sent", "invite_sent");

      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId,
        action: "interview_invite_sent",
        details: {
          auto_assigned_interviewer_id: interviewerId,
          booking_url: bookingUrl,
          is_manual_scheduling: isManualScheduling,
          reply_to: emailReplyTo,
        },
        orgId,
      });

      const [profile] = await tx
        .select({ name: profiles.name, email: profiles.email })
        .from(profiles)
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));

      return {
        userId: application.userId,
        profileName: profile?.name ?? null,
        profileEmail: profile?.email ?? null,
        assignedInterviewerId: interviewerId,
        bookingUrl,
        isManualScheduling,
        emailReplyTo,
        previousStatus: currentStatus,
      };
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Unknown error" };
  }

  const bookingUrl = txResult.bookingUrl ?? undefined;
  const isManualScheduling = txResult.isManualScheduling;
  const emailReplyTo = txResult.emailReplyTo ?? undefined;

  // Side effects after tx
  if (txResult.profileEmail) {
    const firstName = txResult.profileName?.split(" ")[0] || "Applicant";
    const inviteTemplateId = isManualScheduling ? "application_status_invite_manual" : "application_status_invite";
    const inviteVars: Record<string, string> = { firstName };
    if (bookingUrl) inviteVars.interviewLink = bookingUrl;
    await sendApplicantStatusEmail({
      to: txResult.profileEmail,
      memberId: txResult.userId,
      orgId,
      firstName,
      status: "invite_sent",
      templateId: inviteTemplateId,
      templateVars: inviteVars,
      defaultSubject: `Let's Chat! Vibe Check Invite for ${getCampBranding().name}`,
      emailType: "interview_invite",
      replyTo: emailReplyTo,
      extras: { interviewLink: bookingUrl, replyToSchedule: isManualScheduling },
    });

    sendPush({
      userIds: [txResult.userId],
      orgId,
      title: "Vibe Check Invitation",
      body: `Schedule your ${getCampBranding().name} vibe check`,
      category: "interview_invite",
      data: { type: "application", id: applicationId },
    }).catch(pushNoop);
  }

  // Outbound webhook (ADR-025 / PLA-651): notify external integrations.
  void emitApplicationStatusChanged({
    orgId,
    applicationId,
    userId: txResult.userId,
    status: "invite_sent",
    previousStatus: txResult.previousStatus,
  }).catch((err) =>
    logError(err, {
      action: "sendInterviewInvite.emitWebhook",
      extra: { applicationId, orgId, userId: txResult.userId },
    }),
  );

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.INTERVIEW_INVITE_SENT, { applicationId });
  return { success: true };
}

export async function approveApplication(applicationId: string) {
  const { orgId, orgSlug, userId: actorUserId } = await requireOrgContext();
  const memberPayDuesLink = `${orgOrigin(orgSlug)}/member/pay-dues`;

  const currentYear = new Date().getFullYear();

  // All reads + mutations in a single transaction to prevent TOCTOU races
  let txResult: { userId: string; profileName: string | null; profileEmail: string | null; previousStatus: string };
  try {
    txResult = await runWithCapGate(orgId, "members", async (tx) => {
      // Read application inside tx to prevent stale state
      const [application] = await tx
        .select({
          userId: applications.userId,
          agreesToPrinciples: applications.agreesToPrinciples,
          status: applications.status,
          commitmentValues: applications.commitmentValues,
        })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      if (!application) throw new Error("Application not found");

      // Contract: Validate approval is allowed
      const currentStatus = application.status as ApplicationStatus;
      const approval = canApprove(currentStatus, application.agreesToPrinciples);
      if (!approval.allowed) throw new Error(`Cannot approve: ${approval.reason}`);
      assertValidTransition(currentStatus, "approved");

      // Contract: Validate profile status transition
      const [currentProfile] = await tx
        .select({ status: profiles.status })
        .from(profiles)
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));
      assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "approved");

      // Lock-aware capacity check: FOR UPDATE locks approved rows so concurrent
      // approvals serialize — the second tx waits and sees the updated count
      if (CAMP_CAPACITY > 0) {
        // Lock approved rows to serialize concurrent approvals, then count
        const capacityResult = await tx.execute<{ count: number }>(sql`
          WITH locked AS (
            SELECT id FROM applications
            WHERE year = ${currentYear} AND status = 'approved' AND org_id = ${orgId}
            FOR UPDATE
          )
          SELECT COUNT(*)::int AS count FROM locked
        `);
        const count = capacityResult[0]?.count ?? 0;
        if (count >= CAMP_CAPACITY) {
          throw new Error(`CAPACITY:Camp is at capacity (${count}/${CAMP_CAPACITY}). Consider waitlisting instead.`);
        }
      }

      // Atomic: application + profile + audit log
      await tx
        .update(applications)
        .set({
          status: "approved",
          decision: "approved",
          decisionMadeByUserId: actorUserId,
          decisionMadeAt: new Date().toISOString(),
        })
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      await tx
        .update(profiles)
        .set({ status: "approved", role: "member" })
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));

      // Create member_camp_years row so newly approved member passes attendance gate
      await tx
        .insert(memberCampYears)
        .values({ userId: application.userId, year: currentYear, orgId })
        .onConflictDoNothing({ target: [memberCampYears.userId, memberCampYears.year, memberCampYears.orgId] });

      // Seed member_commitments from values collected at apply time (PLA-682). Each
      // value is validated against the live definition (org + year + active); unknown
      // ids or out-of-bounds values are skipped rather than failing the approval.
      const applicationCommitments = (application.commitmentValues ?? {}) as Record<string, unknown>;
      const commitmentIds = Object.keys(applicationCommitments);
      if (commitmentIds.length > 0) {
        const defs = await tx
          .select({
            id: commitments.id,
            dataType: commitments.dataType,
            minValue: commitments.minValue,
            maxValue: commitments.maxValue,
          })
          .from(commitments)
          .where(
            and(
              inArray(commitments.id, commitmentIds),
              eq(commitments.orgId, orgId),
              eq(commitments.year, currentYear),
              eq(commitments.isActive, true),
            ),
          );
        const defById = new Map(defs.map((d) => [d.id, d]));
        for (const [commitmentId, raw] of Object.entries(applicationCommitments)) {
          const def = defById.get(commitmentId);
          if (!def) continue;
          let value: number | boolean;
          if (def.dataType === "integer") {
            if (typeof raw !== "number" || !Number.isInteger(raw)) continue;
            if (def.minValue !== null && raw < def.minValue) continue;
            if (def.maxValue !== null && raw > def.maxValue) continue;
            value = raw;
          } else {
            if (typeof raw !== "boolean") continue;
            value = raw;
          }
          await tx
            .insert(memberCommitments)
            .values({ orgId, memberId: application.userId, commitmentId, value, year: currentYear })
            .onConflictDoUpdate({
              target: [memberCommitments.memberId, memberCommitments.commitmentId, memberCommitments.year],
              set: { value, updatedAt: new Date().toISOString() },
            });
        }
      }

      // Postcondition: application and profile statuses are in sync
      assertApplicationProfileSync("approved", "approved");

      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId,
        action: "approved",
        details: { payment_link: GIVEBUTTER_LINK },
        orgId,
      });

      // Read profile name/email for post-tx side effects
      const [profile] = await tx
        .select({ name: profiles.name, email: profiles.email })
        .from(profiles)
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));

      return {
        userId: application.userId,
        profileName: profile?.name ?? null,
        profileEmail: profile?.email ?? null,
        previousStatus: currentStatus,
      };
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    // Distinguish capacity error (return capacityReached flag)
    if (message.startsWith("CAPACITY:")) {
      return { error: message.slice("CAPACITY:".length), capacityReached: true };
    }
    return { error: message };
  }

  // Side effects after tx commits
  if (txResult.profileEmail) {
    const firstName = txResult.profileName?.split(" ")[0] || "Camper";
    await sendApplicantStatusEmail({
      to: txResult.profileEmail,
      memberId: txResult.userId,
      orgId,
      firstName,
      status: "approved",
      templateId: "application_status_approved",
      templateVars: { firstName, paymentLink: memberPayDuesLink },
      defaultSubject: `WELCOME HOME! You're officially invited to ${getCampBranding().name}! 🎉`,
      emailType: "application_approved",
      extras: { paymentLink: memberPayDuesLink },
    });

    sendPush({
      userIds: [txResult.userId],
      orgId,
      title: "Application Approved!",
      body: `Welcome to ${getCampBranding().name}!`,
      category: "application_approved",
      data: { type: "application", id: applicationId },
    }).catch(pushNoop);
  }

  // Trigger onboarding drip in Brevo only if org has an active campaigns integration
  if (txResult.profileEmail) {
    let hasCampaigns = false;
    try {
      hasCampaigns = await hasCampaignsIntegration(orgId);
    } catch (err) {
      logError(err, { action: "approval.brevo_drip", extra: { orgId } });
    }
    if (hasCampaigns) {
      sendBrevoEvent(txResult.profileEmail, "member_approved");
    }
  }

  // Sync newly approved member to Crowded contacts (non-blocking)
  {
    const [org] = await dbAdmin.select().from(organizations).where(eq(organizations.id, orgId));
    if (org?.financialProvider === "crowded" && org.crowdedChapterId && org.crowdedStatus === "active") {
      syncMembersToContacts({ orgId, chapterId: org.crowdedChapterId, profileIds: [txResult.userId] }).catch((err) =>
        logError(err, { action: "approval.crowded_sync", extra: { profileId: txResult.userId, orgId } }),
      );
    }
  }

  // Outbound webhook (ADR-025 / PLA-651): notify external integrations.
  void emitApplicationStatusChanged({
    orgId,
    applicationId,
    userId: txResult.userId,
    status: "approved",
    previousStatus: txResult.previousStatus,
  }).catch((err) =>
    logError(err, {
      action: "approveApplication.emitWebhook",
      extra: { applicationId, orgId, userId: txResult.userId },
    }),
  );

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.APPLICATION_APPROVED, { applicationId });
  return { success: true };
}

export async function rejectApplication(applicationId: string, reason: string) {
  const { orgId, userId: actorUserId } = await requireOrgContext();

  let txResult: { userId: string; profileName: string | null; profileEmail: string | null; previousStatus: string };
  try {
    txResult = await dbAdmin.transaction(async (tx) => {
      const [application] = await tx
        .select({ userId: applications.userId, status: applications.status })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      if (!application) throw new Error("Application not found");

      const currentStatus = application.status as ApplicationStatus;
      assertValidTransition(currentStatus, "rejected");

      const [currentProfile] = await tx
        .select({ status: profiles.status })
        .from(profiles)
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));
      assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "rejected");

      await tx
        .update(applications)
        .set({
          status: "rejected",
          decision: "rejected",
          rejectionReason: reason,
          decisionMadeByUserId: actorUserId,
          decisionMadeAt: new Date().toISOString(),
        })
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      await tx
        .update(profiles)
        .set({ status: "rejected" })
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));

      // Postcondition: application and profile statuses are in sync
      assertApplicationProfileSync("rejected", "rejected");

      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId,
        action: "rejected",
        details: { reason },
        orgId,
      });

      const [profile] = await tx
        .select({ name: profiles.name, email: profiles.email })
        .from(profiles)
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));

      return {
        userId: application.userId,
        profileName: profile?.name ?? null,
        profileEmail: profile?.email ?? null,
        previousStatus: currentStatus,
      };
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Unknown error" };
  }

  if (txResult.profileEmail) {
    const firstName = txResult.profileName?.split(" ")[0] || "Applicant";
    await sendApplicantStatusEmail({
      to: txResult.profileEmail,
      memberId: txResult.userId,
      orgId,
      firstName,
      status: "rejected",
      templateId: "application_status_rejected",
      templateVars: { firstName },
      defaultSubject: `Update regarding your ${getCampBranding().name} application`,
      emailType: "application_rejected",
    });

    sendPush({
      userIds: [txResult.userId],
      orgId,
      title: "Application Update",
      body: "Your application status has been updated",
      category: "application_rejected",
      data: { type: "application", id: applicationId },
    }).catch(pushNoop);
  }

  // Outbound webhook (ADR-025 / PLA-651): notify external integrations.
  void emitApplicationStatusChanged({
    orgId,
    applicationId,
    userId: txResult.userId,
    status: "rejected",
    previousStatus: txResult.previousStatus,
  }).catch((err) =>
    logError(err, {
      action: "rejectApplication.emitWebhook",
      extra: { applicationId, orgId, userId: txResult.userId },
    }),
  );

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.APPLICATION_REJECTED, { applicationId });
  return { success: true };
}

export async function waitlistApplication(applicationId: string, reason?: string) {
  const { orgId, userId: actorUserId } = await requireOrgContext();

  let txResult: { userId: string; profileName: string | null; profileEmail: string | null; previousStatus: string };
  try {
    txResult = await dbAdmin.transaction(async (tx) => {
      const [application] = await tx
        .select({ userId: applications.userId, status: applications.status })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      if (!application) throw new Error("Application not found");

      const currentStatus = application.status as ApplicationStatus;
      assertValidTransition(currentStatus, "waitlisted");

      const [currentProfile] = await tx
        .select({ status: profiles.status })
        .from(profiles)
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));
      assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "waitlisted");

      await tx
        .update(applications)
        .set({
          status: "waitlisted",
          decision: "waitlisted",
          decisionMadeByUserId: actorUserId,
          decisionMadeAt: new Date().toISOString(),
        })
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      await tx
        .update(profiles)
        .set({ status: "waitlisted" })
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));

      // Postcondition: application and profile statuses are in sync
      assertApplicationProfileSync("waitlisted", "waitlisted");

      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId,
        action: "waitlisted",
        details: reason ? { reason } : {},
        orgId,
      });

      const [profile] = await tx
        .select({ name: profiles.name, email: profiles.email })
        .from(profiles)
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));

      return {
        userId: application.userId,
        profileName: profile?.name ?? null,
        profileEmail: profile?.email ?? null,
        previousStatus: currentStatus,
      };
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return { error: message };
  }

  if (txResult.profileEmail) {
    const firstName = txResult.profileName?.split(" ")[0] || "Applicant";
    await sendApplicantStatusEmail({
      to: txResult.profileEmail,
      memberId: txResult.userId,
      orgId,
      firstName,
      status: "waitlisted",
      templateId: "application_status_waitlisted",
      templateVars: { firstName },
      defaultSubject: `You're on the ${getCampBranding().name} waitlist`,
      emailType: "application_waitlisted",
    });

    sendPush({
      userIds: [txResult.userId],
      orgId,
      title: "Application Update",
      body: "You've been added to the waitlist",
      category: "application_waitlisted",
      data: { type: "application", id: applicationId },
    }).catch(pushNoop);
  }

  // Outbound webhook (ADR-025 / PLA-651): notify external integrations.
  void emitApplicationStatusChanged({
    orgId,
    applicationId,
    userId: txResult.userId,
    status: "waitlisted",
    previousStatus: txResult.previousStatus,
  }).catch((err) =>
    logError(err, {
      action: "waitlistApplication.emitWebhook",
      extra: { applicationId, orgId, userId: txResult.userId },
    }),
  );

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.APPLICATION_WAITLISTED, { applicationId });
  return { success: true };
}

export async function assignInterviewer(applicationId: string, interviewerIdParam: string | null) {
  const { orgId, userId: actorUserId } = await requireOrgContext();

  try {
    await dbAdmin
      .update(applications)
      .set({ assignedInterviewerId: interviewerIdParam })
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

    // Create audit log entry
    await dbAdmin.insert(applicationAuditLogs).values({
      applicationId,
      actorUserId,
      action: "interviewer_assigned",
      details: { interviewer_id: interviewerIdParam },
      orgId,
    });

    // Interviewer assignment notifications are handled by a third-party service.
    if (interviewerIdParam) {
      const interviewer = await dbAdmin.query.interviewers.findFirst({
        columns: { userId: true },
        where: and(eq(interviewers.id, interviewerIdParam), eq(interviewers.orgId, orgId)),
      });

      if (interviewer?.userId) {
        const application = await dbAdmin.query.applications.findFirst({
          columns: { userId: true },
          where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
        });
        let applicantName = "an applicant";
        if (application?.userId) {
          const applicantProfile = await dbAdmin.query.profiles.findFirst({
            columns: { name: true },
            where: and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)),
          });
          applicantName = applicantProfile?.name || "an applicant";
        }

        sendPush({
          userIds: [interviewer.userId],
          orgId,
          title: "Interviewer Assignment",
          body: `You've been assigned to conduct a vibe check with ${applicantName}`,
          category: "interviewer_assigned",
          data: { type: "application", id: applicationId },
        }).catch(pushNoop);
      }
    }

    invalidate.adminApplications();
    invalidate.adminApplicationDetail(applicationId);
    track(actorUserId, EVENTS.INTERVIEWER_ASSIGNED, { applicationId, interviewerId: interviewerIdParam });
    return { success: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Unknown error" };
  }
}

export async function markInterviewComplete(applicationId: string) {
  const { orgId, userId: actorUserId } = await requireOrgContext();

  try {
    await dbAdmin.transaction(async (tx) => {
      const [application] = await tx
        .select({ userId: applications.userId, status: applications.status })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      if (!application) throw new Error("Application not found");

      const currentStatus = application.status as ApplicationStatus;
      const canComplete = canMarkInterviewComplete(currentStatus);
      if (!canComplete.allowed) throw new Error(canComplete.reason ?? "Cannot mark vibe check complete");
      assertValidTransition(currentStatus, "interviewed");

      const [currentProfile] = await tx
        .select({ status: profiles.status })
        .from(profiles)
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));
      assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "interviewed");

      await tx
        .update(applications)
        .set({ status: "interviewed", interviewedAt: new Date().toISOString() })
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      await tx
        .update(profiles)
        .set({ status: "interviewed" })
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));

      // Postcondition: application and profile statuses are in sync
      assertApplicationProfileSync("interviewed", "interviewed");

      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId,
        action: "interview_completed",
        details: {},
        orgId,
      });
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Unknown error" };
  }

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.INTERVIEW_COMPLETED, { applicationId });
  return { success: true };
}

export async function addRedFlag(applicationId: string, flag: string) {
  const { orgId, userId: actorUserId } = await requireOrgContext();

  const application = await dbAdmin.query.applications.findFirst({
    columns: { interviewRedFlags: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
  });

  if (!application) {
    return { error: "Application not found" };
  }

  const existingFlags = (application.interviewRedFlags as Record<string, unknown>[]) || [];
  const newFlag = {
    flag,
    logged_by: actorUserId,
    logged_at: new Date().toISOString(),
  };

  await dbAdmin
    .update(applications)
    .set({
      interviewRedFlags: [...existingFlags, newFlag],
    })
    .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

  // Create audit log entry
  await dbAdmin.insert(applicationAuditLogs).values({
    applicationId,
    actorUserId,
    action: "red_flag_added",
    details: { flag },
    orgId,
  });

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.RED_FLAG_ADDED, { applicationId });
  return { success: true };
}

export async function getAdminUsers() {
  const { orgId } = await requireOrgContext();

  const admins = await dbAdmin.query.profiles.findMany({
    columns: { id: true, name: true },
    where: and(eq(profiles.role, "admin"), eq(profiles.orgId, orgId)),
    orderBy: [profiles.name],
  });

  return admins;
}

/**
 * Active interviewers for the current org (PLA-224). Used by the admin
 * manual-scheduling UI to populate the interviewer select. Returns
 * `interviewers.id` (NOT `profiles.id`) so the value passed to
 * `scheduleInterviewManually` resolves the right row.
 */
export async function getActiveInterviewers(): Promise<{ id: string; name: string; isActive: boolean }[]> {
  const { orgId } = await requireOrgContext();
  const rows = await dbAdmin
    .select({
      id: interviewers.id,
      name: profiles.name,
      isActive: interviewers.isActive,
    })
    .from(interviewers)
    .leftJoin(profiles, and(eq(interviewers.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(and(eq(interviewers.orgId, orgId), eq(interviewers.isActive, true)))
    .orderBy(profiles.name);
  return rows.map((r) => ({ id: r.id, name: r.name ?? "Unknown", isActive: r.isActive }));
}

export async function getActiveInterviewerCount(): Promise<number> {
  const { orgId } = await requireAdminContext();
  const result = await dbAdmin
    .select({ count: sql<number>`count(*)::int` })
    .from(interviewers)
    .where(and(eq(interviewers.orgId, orgId), eq(interviewers.isActive, true)));
  return result[0]?.count ?? 0;
}

export async function getInterviewerWorkload() {
  // Ensure caller is authenticated (admin)
  await requireOrgContext();

  // Note: the interviewer_workload view does not include org_id in its SQL projection,
  // so we cannot filter by orgId here. The view already scopes to current year.
  const workload = await dbAdmin.select().from(interviewerWorkload).orderBy(interviewerWorkload.pendingInterviews);

  return workload;
}

export async function addInterviewNote(applicationId: string, note: string) {
  const { orgId, userId: actorUserId } = await requireOrgContext();

  const actorProfile = await dbAdmin.query.profiles.findFirst({
    columns: { id: true, name: true },
    where: and(eq(profiles.id, actorUserId), eq(profiles.orgId, orgId)),
  });

  const application = await dbAdmin.query.applications.findFirst({
    columns: { interviewerNotes: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
  });

  if (!application) {
    return { error: "Application not found" };
  }

  const existingNotes = (application.interviewerNotes as Record<string, unknown>[]) || [];
  const newNote = {
    interviewer: actorProfile?.name || "Unknown",
    date: new Date().toISOString(),
    note,
  };

  await dbAdmin
    .update(applications)
    .set({
      interviewerNotes: [...existingNotes, newNote],
    })
    .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

  // Create audit log entry
  await dbAdmin.insert(applicationAuditLogs).values({
    applicationId,
    actorUserId,
    action: "note_added",
    details: { interviewer: actorProfile?.name || "Unknown" },
    orgId,
  });

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.INTERVIEW_NOTE_ADDED, { applicationId });
  return { success: true };
}

/**
 * Manually schedule an interview for an application (PLA-224).
 * Admin picks the interviewer + date/time directly, bypassing the
 * applicant self-book flow. If an interview is already scheduled, the
 * existing booking and its Google Calendar event are cancelled before
 * the new booking is created.
 *
 * Allowed source statuses: `invite_sent`, `interview_scheduled` (reschedule).
 * For `pending` apps, admin must send invite first (matches existing flow).
 */
export async function scheduleInterviewManually(
  applicationId: string,
  input: {
    interviewerId: string;
    startsAt: string;
    endsAt: string;
    timezone: string;
  },
): Promise<{ success: true; bookingId: string } | { error: string }> {
  const { orgId, userId: actorUserId } = await requireAdminContext();

  if (!applicationId || !input.interviewerId || !input.startsAt || !input.endsAt) {
    return { error: "Missing required fields" };
  }

  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    return { error: "Invalid date/time" };
  }
  if (endsAt.getTime() <= startsAt.getTime()) {
    return { error: "End time must be after start time" };
  }

  const application = await dbAdmin.query.applications.findFirst({
    columns: { id: true, userId: true, status: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
  });

  if (!application) {
    return { error: "Application not found" };
  }

  const currentStatus = application.status as ApplicationStatus | null;
  if (currentStatus !== "invite_sent" && currentStatus !== "interview_scheduled") {
    return {
      error:
        currentStatus === "pending"
          ? "Send the vibe check invite first, then schedule manually"
          : `Cannot manually schedule from status '${currentStatus ?? "unknown"}'`,
    };
  }

  // Reschedule: cancel any existing confirmed booking + its Google event.
  if (currentStatus === "interview_scheduled") {
    const existing = await dbAdmin.query.interviewBookings.findFirst({
      columns: { id: true },
      where: and(
        eq(interviewBookings.applicationId, applicationId),
        eq(interviewBookings.orgId, orgId),
        eq(interviewBookings.status, "confirmed"),
      ),
    });
    if (existing) {
      const cancelResult = await cancelInterviewBooking({
        bookingId: existing.id,
        orgId,
        cancelledBy: actorUserId,
        reason: "Rescheduled by admin",
      });
      if (!cancelResult.success) {
        return { error: cancelResult.error };
      }
    }
  }

  // Resolve a booking link for the org. Admin manual scheduling reuses
  // whatever active link exists (the row's durationMinutes is metadata —
  // the actual duration comes from startsAt/endsAt).
  const bookingLink = await dbAdmin.query.bookingLinks.findFirst({
    columns: { id: true },
    where: and(eq(bookingLinks.orgId, orgId), eq(bookingLinks.isActive, true)),
  });
  if (!bookingLink) {
    return { error: "No active booking link configured for this org" };
  }

  // Look up applicant profile for name/email.
  const applicantProfile = await dbAdmin.query.profiles.findFirst({
    columns: { name: true, email: true },
    where: and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)),
  });
  if (!applicantProfile?.email) {
    return { error: "Applicant profile not found" };
  }

  // Verify interviewer is active + org-scoped before handing to the shared core.
  const interviewer = await dbAdmin.query.interviewers.findFirst({
    columns: { id: true, isActive: true },
    where: and(eq(interviewers.id, input.interviewerId), eq(interviewers.orgId, orgId)),
  });
  if (!interviewer) {
    return { error: "Interviewer not found" };
  }
  if (!interviewer.isActive) {
    return { error: "Interviewer is not active" };
  }

  const bookingResult = await createInterviewBooking({
    applicationId,
    orgId,
    bookingLinkId: bookingLink.id,
    interviewerId: interviewer.id,
    candidateName: applicantProfile.name ?? "Applicant",
    candidateEmail: applicantProfile.email,
    candidateTimezone: input.timezone,
    startsAt,
    endsAt,
  });

  if (!bookingResult.success) {
    return { error: bookingResult.error };
  }

  await dbAdmin.insert(applicationAuditLogs).values({
    applicationId,
    actorUserId,
    action: "interview_scheduled_manually",
    details: {
      interviewer_id: interviewer.id,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      was_reschedule: currentStatus === "interview_scheduled",
    },
    orgId,
  });

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.INTERVIEWER_ASSIGNED, {
    applicationId,
    interviewerId: interviewer.id,
    manual: true,
  });

  return { success: true, bookingId: bookingResult.data.bookingId };
}
