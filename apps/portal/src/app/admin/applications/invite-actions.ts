"use server";

import { dbAdmin } from "@playa-os/db/client";
import { applicationAuditLogs, applications, interviewers, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { lockApplicationProfilesForWrite } from "@playa-os/portal-data/applications/profile-write-lock";
import { getOrgName } from "@playa-os/portal-data/config/org-branding";
import {
  type ApplicationStatus,
  assertApplicationProfileSync,
  assertValidProfileTransition,
  assertValidTransition,
  canSendInterviewInvite,
  type ProfileStatus,
} from "@playa-os/portal-data/contracts";
import { getOrgApplicationReplyAddress } from "@playa-os/portal-data/email/reply-routing";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { emitApplicationStatusChanged } from "@playa-os/portal-data/webhooks/emit";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, EventReadOnlyError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, eq, sql } from "drizzle-orm";

import { sendApplicantStatusEmail } from "./notifications";

export async function sendInterviewInvite(applicationId: string) {
  const { orgId, orgSlug, userId: actorUserId } = await requireAdminContext();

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
      // Read the applicant and any pre-assigned interviewer unlocked, so their profiles can be
      // locked before the application row (context/knowledge/patterns/event-row-lock-order.md).
      const [unlocked] = await tx
        .select({
          userId: applications.userId,
          status: applications.status,
          assignedInterviewerId: applications.assignedInterviewerId,
        })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));
      if (!unlocked) throw new Error("Application not found");
      // Refuse early, before an interviewer is picked; the status is checked again under the lock.
      const canInviteUnlocked = canSendInterviewInvite(unlocked.status as ApplicationStatus);
      if (!canInviteUnlocked.allowed) throw new Error(canInviteUnlocked.reason ?? "Cannot send vibe check invite");

      // Get next interviewer if not already assigned. get_next_interviewer() takes no row locks, so
      // it runs before the profile locks. It filters on current_org_id(), a JWT claim unset under
      // dbAdmin (playa-0i3qp.11.2.41).
      interviewerId = unlocked.assignedInterviewerId;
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

      // Org, the applicant's and the interviewer's profiles (the profile update and the
      // assigned_interviewer_id foreign key), the application, then the event: an archived event
      // refuses the invite (ADR-132).
      await lockApplicationProfilesForWrite(tx, orgId, applicationId, [unlocked.userId, interviewerId]);

      const [application] = await tx
        .select({
          userId: applications.userId,
          status: applications.status,
          assignedInterviewerId: applications.assignedInterviewerId,
        })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      if (!application) throw new Error("Application not found");
      // Read unlocked above: if either changed, the wrong profiles are locked.
      if (
        application.userId !== unlocked.userId ||
        application.assignedInterviewerId !== unlocked.assignedInterviewerId
      ) {
        throw new ConflictError("Application changed while the invite was being sent");
      }

      const currentStatus = application.status as ApplicationStatus;
      const canInvite = canSendInterviewInvite(currentStatus);
      if (!canInvite.allowed) throw new Error(canInvite.reason ?? "Cannot send vibe check invite");
      assertValidTransition(currentStatus, "invite_sent");

      const [currentProfile] = await tx
        .select({ status: profiles.status })
        .from(profiles)
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));
      assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, "invite_sent");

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
        emailReplyTo = await getOrgApplicationReplyAddress(orgId, applicationId, tx);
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
    if (err instanceof EventReadOnlyError) return { error: err.message, code: "EVENT_READ_ONLY" as const };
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
  return { success: true as const };
}
