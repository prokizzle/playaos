"use server";

import { dbAdmin } from "@playa-os/db/client";
import { organizations, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { sendBrevoEvent } from "@playa-os/portal-data/analytics/destinations/brevo";
import { transitionApplicationForOrg } from "@playa-os/portal-data/applications/transition";
import { getOrgName } from "@playa-os/portal-data/config/org-branding";
import { syncMembersToContacts } from "@playa-os/portal-data/crowded/sync";
import { hasCampaignsIntegration } from "@playa-os/portal-data/email/providers/campaigns";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { emitApplicationStatusChanged } from "@playa-os/portal-data/webhooks/emit";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, eq } from "drizzle-orm";

import { sendApplicantStatusEmail } from "./notifications";

type TransitionFailure = Extract<Awaited<ReturnType<typeof transitionApplicationForOrg>>, { ok: false }>;

/**
 * A failed transition as the action's `{ error }` result. An archived event (ADR-128/132) also
 * carries `code: "EVENT_READ_ONLY"`, the code the portal's other read-only refusals return. A full
 * event carries `code: "event_full"`, so the UI can offer the event waitlist (playa-0i3qp.11.59).
 */
function transitionFailure(result: TransitionFailure): { error: string; code?: "EVENT_READ_ONLY" | "event_full" } {
  if (result.code === "event_read_only") return { error: result.error, code: "EVENT_READ_ONLY" };
  if (result.code === "event_full") return { error: result.error, code: "event_full" };
  return { error: result.error };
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
    return transitionFailure(result);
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
  return { success: true as const };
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
    return transitionFailure(result);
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
  return { success: true as const };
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
    return transitionFailure(result);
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
  return { success: true as const };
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
    return transitionFailure(result);
  }

  invalidate.adminApplications();
  invalidate.adminApplicationDetail(applicationId);
  track(actorUserId, EVENTS.INTERVIEW_COMPLETED, { applicationId });
  return { success: true as const };
}
