"use server";

import { dbAdmin } from "@playa-os/db/client";
import {
  applicationAuditLogs,
  applications,
  bookingLinks,
  interviewBookings,
  interviewers,
  interviewerWorkload,
  organizations,
  profiles,
} from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { sendBrevoEvent } from "@playa-os/portal-data/analytics/destinations/brevo";
import { getApplicationCapacityForOrg, getApprovedApplicationCount } from "@playa-os/portal-data/applications/capacity";
import { transitionApplicationForOrg } from "@playa-os/portal-data/applications/transition";
import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { getOrgName } from "@playa-os/portal-data/config/org-branding";
import {
  type ApplicationStatus,
  assertApplicationProfileSync,
  assertValidProfileTransition,
  assertValidTransition,
  canSendInterviewInvite,
  type ProfileStatus,
} from "@playa-os/portal-data/contracts";
import { syncMembersToContacts } from "@playa-os/portal-data/crowded/sync";
import { hasCampaignsIntegration } from "@playa-os/portal-data/email/providers/campaigns";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { cancelInterviewBooking, createInterviewBooking } from "@playa-os/portal-data/scheduling/booking";
import { emitApplicationStatusChanged } from "@playa-os/portal-data/webhooks/emit";
import { invalidate } from "@playa-os/portal-infra/cache";
import { adminReadOrFallback } from "@playa-os/portal-infra/errors";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, desc, eq, inArray, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { sendApplicantStatusEmail } from "./notifications";

interface ApplicationFilters {
  status?: string;
  search?: string;
  virginBurner?: boolean;
  hasReferral?: boolean;
}

/** An IANA zone `Intl` recognizes; empty/whitespace is handled by the caller. */
function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export async function getApprovedCount() {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();
    return getApprovedApplicationCount(orgId);
  }, 0);
}

export async function checkCapacity(): Promise<{ atCapacity: boolean; current: number; limit: number }> {
  return adminReadOrFallback(
    async () => {
      const { orgId } = await requireAdminContext();
      return getApplicationCapacityForOrg(orgId);
    },
    { atCapacity: false, current: 0, limit: 0 },
  );
}

export async function getApplications(statusOrFilters?: string | ApplicationFilters) {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();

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
      .leftJoin(profiles, and(eq(applications.userId, profiles.id), eq(profiles.orgId, orgId)))
      .leftJoin(
        referredByProfile,
        and(eq(applications.referredByUserId, referredByProfile.id), eq(referredByProfile.orgId, orgId)),
      )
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
        return (
          profile?.name?.toLowerCase().includes(searchLower) || profile?.email?.toLowerCase().includes(searchLower)
        );
      });
    }

    return data;
  }, []);
}

export async function sendInterviewInvite(applicationId: string) {
  const { orgId, orgSlug, userId: actorUserId } = await requireAdminContext();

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
      // interviewerId is a profiles.id (both application.assignedInterviewerId and
      // get_next_interviewer() resolve to profiles.id, not interviewers.id) — match
      // on interviewers.userId, the unique FK back to that profile.
      const [interviewer] = await tx
        .select({
          schedulingType: interviewers.schedulingType,
          externalSchedulingUrl: interviewers.externalSchedulingUrl,
        })
        .from(interviewers)
        .where(and(eq(interviewers.userId, interviewerId), eq(interviewers.orgId, orgId)));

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
    const campName = await getOrgName(orgId);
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
      defaultSubject: `Let's Chat! Vibe Check Invite for ${campName}`,
      emailType: "interview_invite",
      replyTo: emailReplyTo,
      extras: { interviewLink: bookingUrl, replyToSchedule: isManualScheduling },
    });

    sendPush({
      userIds: [txResult.userId],
      orgId,
      title: "Vibe Check Invitation",
      body: `Schedule your ${campName} vibe check`,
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
  const { orgId, orgSlug, userId: actorUserId } = await requireAdminContext();
  const memberPayDuesLink = `${orgOrigin(orgSlug)}/member/pay-dues`;

  // Both capacity gates (soft CAMP_CAPACITY + the members plan limit) run inside
  // transitionApplicationForOrg under the org row lock, so concurrent approvals
  // can't race past the cap. Both surface here as code === "capacity".
  const result = await transitionApplicationForOrg({
    db: dbAdmin,
    orgId,
    applicationId,
    to: "approved",
    actorProfileId: actorUserId,
    notify: false,
  });
  if (!result.ok) {
    if (result.code === "capacity") {
      return { error: result.error, capacityReached: true };
    }
    return { error: result.error };
  }

  const txResult = result.value;

  // Crowded payments resolve the payer by profiles.crowded_contact_id (PLA-679). Sync the
  // approved member to Crowded before emailing a payment link — otherwise a fast payer can
  // trigger collect.payment.succeeded while crowded_contact_id is still null, the webhook
  // acks CONTACT_NOT_FOUND_ERROR as non-retryable, and the payment/add-on credit is lost.
  // syncMembersToContacts swallows batch API failures (sets crowded_sync_pending), so verify
  // crowded_contact_id before including the payment link in the approval email.
  // The whole readiness check runs after the approval has committed, so it must never
  // throw: a transient DB failure here would crash the action and skip the approval
  // email entirely. On any failure, fall back to the no-payment-link email — the
  // crowded_sync_pending retry path covers the sync.
  let crowdedPaymentReady = true;
  try {
    const [org] = await dbAdmin.select().from(organizations).where(eq(organizations.id, orgId));
    if (org?.financialProvider === "crowded" && org.crowdedChapterId && org.crowdedStatus === "active") {
      try {
        await syncMembersToContacts({ orgId, chapterId: org.crowdedChapterId, profileIds: [txResult.userId] });
      } catch (err) {
        logError(err, { action: "approval.crowded_sync", extra: { profileId: txResult.userId, orgId } });
      }

      const [syncedProfile] = await dbAdmin
        .select({ crowdedContactId: profiles.crowdedContactId })
        .from(profiles)
        .where(and(eq(profiles.id, txResult.userId), eq(profiles.orgId, orgId)));

      if (!syncedProfile?.crowdedContactId) {
        crowdedPaymentReady = false;
        logWarning("Crowded contact sync incomplete — withholding payment link from approval email", {
          action: "approval.crowded_sync_pending",
          extra: { profileId: txResult.userId, orgId, applicationId },
        });
      }
    }
  } catch (err) {
    crowdedPaymentReady = false;
    logError(err, { action: "approval.crowded_sync_verify", extra: { profileId: txResult.userId, orgId } });
  }

  if (txResult.profileEmail) {
    const campName = await getOrgName(orgId);
    const firstName = txResult.profileName?.split(" ")[0] || "Camper";
    const paymentExtras = crowdedPaymentReady ? { paymentLink: memberPayDuesLink } : undefined;
    await sendApplicantStatusEmail({
      to: txResult.profileEmail,
      memberId: txResult.userId,
      orgId,
      firstName,
      status: "approved",
      templateId: "application_status_approved",
      templateVars: crowdedPaymentReady ? { firstName, paymentLink: memberPayDuesLink } : { firstName },
      defaultSubject: `WELCOME HOME! You're officially invited to ${campName}! 🎉`,
      emailType: "application_approved",
      extras: paymentExtras,
    });

    sendPush({
      userIds: [txResult.userId],
      orgId,
      title: "Application Approved!",
      body: `Welcome to ${campName}!`,
      category: "application_approved",
      data: { type: "application", id: applicationId },
    }).catch(pushNoop);
  }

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
  const { orgId, userId: actorUserId } = await requireAdminContext();

  const result = await transitionApplicationForOrg({
    db: dbAdmin,
    orgId,
    applicationId,
    to: "rejected",
    actorProfileId: actorUserId,
    reason,
    notify: false,
  });
  if (!result.ok) {
    return { error: result.error };
  }

  const txResult = result.value;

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
      defaultSubject: `Update regarding your ${await getOrgName(orgId)} application`,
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
  const { orgId, userId: actorUserId } = await requireAdminContext();

  const result = await transitionApplicationForOrg({
    db: dbAdmin,
    orgId,
    applicationId,
    to: "waitlisted",
    actorProfileId: actorUserId,
    reason,
    notify: false,
  });
  if (!result.ok) {
    return { error: result.error };
  }

  const txResult = result.value;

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
      defaultSubject: `You're on the ${await getOrgName(orgId)} waitlist`,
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
  const { orgId, userId: actorUserId } = await requireAdminContext();

  try {
    // Select-lock, update, and audit-log insert run in one transaction so concurrent
    // reassignments can't race: without the lock, two admins assigning at once could
    // both read the same "previous" interviewer and one audit entry would misreport it.
    await dbAdmin.transaction(async (tx) => {
      // Read the outgoing interviewer before overwriting it so the audit log can
      // tell a "reassigned from X to Y" story (PLA-93), not just record the new id.
      const [previousApplication] = await tx
        .select({ assignedInterviewerId: applications.assignedInterviewerId })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)))
        .for("update");
      if (!previousApplication) {
        throw new NotFoundError("Application");
      }
      const previousId = previousApplication.assignedInterviewerId ?? null;

      await tx
        .update(applications)
        .set({ assignedInterviewerId: interviewerIdParam })
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      // Skip the audit entry for a no-op reassignment (same interviewer re-picked) —
      // otherwise it logs a confusing "Alice → Alice" line.
      if (previousId === interviewerIdParam) {
        return;
      }

      // Resolve display names for both sides of the reassignment. Both ids are
      // profiles.id (the admin picker's ids — see getAdminUsers/PLA-479).
      const idsToResolve = [...new Set([previousId, interviewerIdParam].filter((id) => id !== null))];
      const nameRows = idsToResolve.length
        ? await tx
            .select({ id: profiles.id, name: profiles.name })
            .from(profiles)
            .where(and(inArray(profiles.id, idsToResolve), eq(profiles.orgId, orgId)))
        : [];
      const nameById = new Map(nameRows.map((r) => [r.id, r.name]));

      // Create audit log entry
      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId,
        action: "interviewer_assigned",
        details: {
          interviewer_id: interviewerIdParam,
          interviewer_name: interviewerIdParam ? (nameById.get(interviewerIdParam) ?? null) : null,
          previous_interviewer_id: previousId,
          previous_interviewer_name: previousId ? (nameById.get(previousId) ?? null) : null,
        },
        orgId,
      });
    });

    // Interviewer assignment notifications are handled by a third-party service.
    if (interviewerIdParam) {
      // interviewerIdParam comes from the admin picker, which lists profiles.id
      // (see getAdminUsers) — match on interviewers.userId, not interviewers.id.
      const interviewer = await dbAdmin.query.interviewers.findFirst({
        columns: { userId: true },
        where: and(eq(interviewers.userId, interviewerIdParam), eq(interviewers.orgId, orgId)),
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
      } else {
        // The admin picker (getAdminUsers) lists all admins, not just those
        // configured in the interviewers table — the assignment itself still
        // saved, but there's no interviewer row to notify.
        logWarning("assignInterviewer: assigned admin has no interviewers row, notification skipped", {
          action: "assignInterviewer",
          extra: { applicationId, orgId, assignedProfileId: interviewerIdParam },
        });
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
  const { orgId, userId: actorUserId } = await requireAdminContext();

  const result = await transitionApplicationForOrg({
    db: dbAdmin,
    orgId,
    applicationId,
    to: "interviewed",
    actorProfileId: actorUserId,
    notify: false,
  });
  if (!result.ok) {
    return { error: result.error };
  }

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.INTERVIEW_COMPLETED, { applicationId });
  return { success: true };
}

export async function addRedFlag(applicationId: string, flag: string) {
  const { orgId, userId: actorUserId } = await requireAdminContext();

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
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();

    const admins = await dbAdmin.query.profiles.findMany({
      columns: { id: true, name: true },
      where: and(eq(profiles.role, "admin"), eq(profiles.orgId, orgId)),
      orderBy: [profiles.name],
    });

    return admins;
  }, []);
}

/**
 * Active interviewers for the current org (PLA-224). Used by the admin
 * manual-scheduling UI to populate the interviewer select. `id` is
 * `interviewers.id` (NOT `profiles.id`) so the value passed to
 * `scheduleInterviewManually` resolves the right row. `userId` (profiles.id)
 * is included so callers can map `application.assignedInterviewerId` —
 * which is always a profiles.id (PLA-479) — back to this interviewer's `id`
 * for the scheduler's default selection.
 */
export async function getActiveInterviewers(): Promise<
  { id: string; userId: string; name: string; isActive: boolean }[]
> {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();
    const rows = await dbAdmin
      .select({
        id: interviewers.id,
        userId: interviewers.userId,
        name: profiles.name,
        isActive: interviewers.isActive,
      })
      .from(interviewers)
      .leftJoin(profiles, and(eq(interviewers.userId, profiles.id), eq(profiles.orgId, orgId)))
      .where(and(eq(interviewers.orgId, orgId), eq(interviewers.isActive, true)))
      .orderBy(profiles.name);
    return rows.map((r) => ({ id: r.id, userId: r.userId, name: r.name ?? "Unknown", isActive: r.isActive }));
  }, []);
}

export async function getActiveInterviewerCount(): Promise<number> {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();
    const result = await dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(interviewers)
      .where(and(eq(interviewers.orgId, orgId), eq(interviewers.isActive, true)));
    return result[0]?.count ?? 0;
  }, 0);
}

export async function getInterviewerWorkload() {
  // requireAdminContext (not requireOrgContext): this is exported from the admin
  // action surface, so any authenticated member could otherwise invoke it and
  // read who is interviewing whom.
  const { orgId } = await requireAdminContext();

  // The view now projects org_id, so this filters instead of returning every
  // org's interviewers. It previously could not: dbAdmin bypasses RLS and the
  // view exposed no org column, so any admin saw the whole platform's workload.
  const workload = await dbAdmin
    .select()
    .from(interviewerWorkload)
    .where(eq(interviewerWorkload.orgId, orgId))
    .orderBy(interviewerWorkload.pendingInterviews);

  return workload;
}

export async function addInterviewNote(applicationId: string, note: string) {
  const { orgId, userId: actorUserId } = await requireAdminContext();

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

  // `timezone` is required AND must be a real IANA zone: an empty/whitespace or
  // unknown value reaches createInterviewBooking, where `toZonedTime` throws
  // after the booking row exists — an action failure with a booking already
  // created. Validate (and normalize) before any database work.
  const timezone = input.timezone?.trim();
  if (!applicationId || !input.interviewerId || !input.startsAt || !input.endsAt || !timezone) {
    return { error: "Missing required fields" };
  }
  if (!isValidTimeZone(timezone)) {
    return { error: "Invalid timezone" };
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
    candidateTimezone: timezone,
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
