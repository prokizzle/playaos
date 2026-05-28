import { getCampBranding } from "@playa-os/portal-data/config/camp";
import {
  type ApplicationStatus,
  assertApplicationProfileSync,
  assertValidProfileTransition,
  assertValidTransition,
  ContractError,
  canApprove,
  canMarkInterviewComplete,
  canSendInterviewInvite,
  type ProfileStatus,
} from "@playa-os/portal-data/contracts";
import { checkPlanLimit, PlanLimitError } from "@playa-os/portal-data/gates/plan-limits";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, sql } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { sendBrevoEvent } from "@/lib/analytics/destinations/brevo";
import { getAppUrl } from "@/lib/app-url";
import { db } from "@/lib/drizzle";
import {
  applicationAuditLogs,
  applications,
  memberCampYears,
  organizations,
  profiles,
} from "@/lib/drizzle/schema/schema";

import { sendApplicantStatusEmail } from "./notifications";

export type TransitionApplicationErrorCode = "not_found" | "invalid_transition" | "capacity" | "internal";

export type TransitionApplicationResult =
  | { ok: true; value: { applicationId: string; status: ApplicationStatus } }
  | { ok: false; code: TransitionApplicationErrorCode; error: string };

interface PostTxNotify {
  userId: string;
  profileName: string | null;
  profileEmail: string | null;
  to: ApplicationStatus;
}

/**
 * Generic, server-validated application status transition (PLA-489).
 *
 * Parameterized by `orgId` so it can be invoked from the admin embed API at
 * src/app/api/embed/v1/admin/applications/[id]/route.ts. Mirrors the
 * decision/interview side-effects of the internal admin server actions
 * (apps/portal/.../applications/actions.ts) — the full state machine is
 * callable, but only transitions allowed by `assertValidTransition` (plus the
 * `canApprove` principles guard and the interviewer-required guard for
 * `invite_sent`) succeed. Every query + mutation is scoped to `orgId`; an
 * application in another org is unreachable (returns `not_found`).
 *
 * Email + push side-effects fire after the transaction commits, matching the
 * internal actions so external-camp dashboards keep parity with the portal.
 */
export async function transitionApplicationForOrg(input: {
  orgId: string;
  applicationId: string;
  to: ApplicationStatus;
  actorProfileId: string;
  rejectionReason?: string;
}): Promise<TransitionApplicationResult> {
  const { orgId, applicationId, to, actorProfileId } = input;
  const currentYear = new Date().getFullYear();

  let notify: PostTxNotify;
  try {
    notify = await db.transaction(async (tx) => {
      const [application] = await tx
        .select({
          userId: applications.userId,
          status: applications.status,
          agreesToPrinciples: applications.agreesToPrinciples,
          assignedInterviewerId: applications.assignedInterviewerId,
        })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      if (!application) {
        throw new ContractError("Application not found", "precondition");
      }

      const currentStatus = application.status as ApplicationStatus;

      // Resolved interviewer for the invite_sent transition: the pre-assigned one,
      // or an auto-assigned one via get_next_interviewer(). Persisted below.
      let resolvedInterviewerId: string | null = application.assignedInterviewerId;

      // Server-validated transition against the canonical state machine.
      assertValidTransition(currentStatus, to);

      // Per-target business guards (surface as 400 alongside transition errors).
      if (to === "approved") {
        const approval = canApprove(currentStatus, application.agreesToPrinciples);
        if (!approval.allowed) {
          throw new ContractError(approval.reason ?? "Cannot approve application", "precondition");
        }
        // Capacity gate (parity with the internal approveApplication): serialize on
        // the org row, then enforce the members plan limit so external-admin
        // approvals can't push the camp past capacity. Throws PlanLimitError when
        // full → mapped to a 409 by the route.
        await tx.execute(sql`SELECT id FROM ${organizations} WHERE id = ${orgId} FOR UPDATE`);
        await checkPlanLimit(orgId, "members", tx as Parameters<typeof checkPlanLimit>[2]);
      }
      if (to === "invite_sent") {
        const canInvite = canSendInterviewInvite(currentStatus);
        if (!canInvite.allowed) {
          throw new ContractError(canInvite.reason ?? "Cannot send interview invite", "precondition");
        }
        // Interviewer-required guard: an invite with no interviewer leaves the
        // applicant with nowhere to book. Use the already-assigned interviewer,
        // otherwise auto-assign; abort if none is available.
        if (!resolvedInterviewerId) {
          const assigned = await tx.execute<{ interviewer_id: string }>(
            sql`SELECT get_next_interviewer() AS interviewer_id`,
          );
          resolvedInterviewerId = assigned[0]?.interviewer_id ?? null;
        }
        if (!resolvedInterviewerId) {
          throw new ContractError("No active interviewers available", "precondition");
        }
      }
      if (to === "interviewed") {
        const canComplete = canMarkInterviewComplete(currentStatus);
        if (!canComplete.allowed) {
          throw new ContractError(canComplete.reason ?? "Cannot mark interview complete", "precondition");
        }
      }

      // Validate the mirrored profile transition (profile + application stay in sync).
      const [currentProfile] = await tx
        .select({ status: profiles.status })
        .from(profiles)
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));
      assertValidProfileTransition((currentProfile?.status ?? null) as ProfileStatus | null, to as ProfileStatus);

      const now = new Date().toISOString();
      const appUpdate: Partial<typeof applications.$inferInsert> = { status: to };
      const profileUpdate: Partial<typeof profiles.$inferInsert> = { status: to };

      if (to === "approved" || to === "rejected" || to === "waitlisted") {
        appUpdate.decision = to;
        appUpdate.decisionMadeByUserId = actorProfileId;
        appUpdate.decisionMadeAt = now;
      }
      if (to === "approved") {
        profileUpdate.role = "member";
      }
      if (to === "rejected" && input.rejectionReason) {
        appUpdate.rejectionReason = input.rejectionReason;
      }
      if (to === "invite_sent") {
        appUpdate.reviewedAt = now;
        appUpdate.assignedInterviewerId = resolvedInterviewerId;
      }
      if (to === "interviewed") {
        appUpdate.interviewedAt = now;
      }

      await tx
        .update(applications)
        .set(appUpdate)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      await tx
        .update(profiles)
        .set(profileUpdate)
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));

      // On approval, ensure the member passes the attendance gate for this year.
      if (to === "approved") {
        await tx
          .insert(memberCampYears)
          .values({ userId: application.userId, year: currentYear, orgId })
          .onConflictDoNothing({ target: [memberCampYears.userId, memberCampYears.year, memberCampYears.orgId] });
      }

      // Postcondition: application + profile statuses are in sync.
      assertApplicationProfileSync(to, to);

      // Map the transition target to an action allowed by the
      // application_audit_logs CHECK constraint; the generic "status_changed"
      // case records the real target status in details so nothing is lost.
      const auditAction = auditActionForTransition(to);
      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId: actorProfileId,
        action: auditAction,
        details: {
          ...(auditAction === "status_changed" ? { status: to } : {}),
          ...(input.rejectionReason ? { reason: input.rejectionReason } : {}),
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
        to,
      };
    });
  } catch (err) {
    if (err instanceof PlanLimitError) {
      return { ok: false, code: "capacity", error: err.message };
    }
    if (err instanceof ContractError) {
      // ContractError wraps the message ("Contract violation (precondition): …"),
      // so match the substring rather than the bare string.
      const code: TransitionApplicationErrorCode = err.message.includes("Application not found")
        ? "not_found"
        : "invalid_transition";
      return { ok: false, code, error: err.message };
    }
    logError(err, { action: "transitionApplicationForOrg", extra: { orgId, applicationId, to } });
    return { ok: false, code: "internal", error: "Failed to transition application" };
  }

  await dispatchTransitionSideEffects({ orgId, applicationId, notify });

  // TODO(PLA-651 follow-up): emit from embed admin transition too. The
  // apps/portal admin actions fire emitApplicationStatusChanged() here; this
  // embed-API path should do the same once userId/previousStatus are plumbed
  // through PostTxNotify so the outbound webhook covers SDK-driven transitions.

  // No server-side cache invalidation here: the embed API is force-dynamic and
  // serves an external deployment. SDK consumers invalidate their own react-query
  // keys in the Slice 2 hooks (per the AC), matching useApplicationSubmit.
  track(input.actorProfileId, transitionEvent(to), { applicationId });

  return { ok: true, value: { applicationId, status: to } };
}

// Transition targets → an action allowed by the application_audit_logs CHECK
// constraint (status_changed | approved | rejected | interview_invite_sent | …).
// Targets without a dedicated action fall back to "status_changed".
function auditActionForTransition(to: ApplicationStatus): string {
  switch (to) {
    case "approved":
      return "approved";
    case "rejected":
      return "rejected";
    case "invite_sent":
      return "interview_invite_sent";
    default:
      return "status_changed";
  }
}

function transitionEvent(to: ApplicationStatus): string {
  switch (to) {
    case "approved":
      return EVENTS.APPLICATION_APPROVED;
    case "rejected":
      return EVENTS.APPLICATION_REJECTED;
    case "waitlisted":
      return EVENTS.APPLICATION_WAITLISTED;
    case "invite_sent":
      return EVENTS.INTERVIEW_INVITE_SENT;
    case "interviewed":
      return EVENTS.INTERVIEW_COMPLETED;
    default:
      return EVENTS.APPLICATION_SUBMITTED;
  }
}

async function dispatchTransitionSideEffects(args: {
  orgId: string;
  applicationId: string;
  notify: PostTxNotify;
}): Promise<void> {
  const { orgId, applicationId, notify } = args;
  if (!notify.profileEmail) return;

  const firstName = notify.profileName?.split(" ")[0] || "Applicant";
  const branding = getCampBranding();

  switch (notify.to) {
    case "approved": {
      const paymentLink = `${getAppUrl()}/member/pay-dues`;
      await sendApplicantStatusEmail({
        to: notify.profileEmail,
        memberId: notify.userId,
        orgId,
        firstName,
        status: "approved",
        templateId: "application_status_approved",
        templateVars: { firstName, paymentLink },
        defaultSubject: `WELCOME HOME! You're officially invited to ${branding.name}!`,
        emailType: "application_approved",
        extras: { paymentLink },
      });
      sendPush({
        userIds: [notify.userId],
        orgId,
        title: "Application Approved!",
        body: `Welcome to ${branding.name}!`,
        category: "application_approved",
        data: { type: "application", id: applicationId },
      }).catch(pushNoop);
      sendBrevoEvent(notify.profileEmail, "member_approved");
      break;
    }
    case "rejected": {
      await sendApplicantStatusEmail({
        to: notify.profileEmail,
        memberId: notify.userId,
        orgId,
        firstName,
        status: "rejected",
        templateId: "application_status_rejected",
        templateVars: { firstName },
        defaultSubject: `Update regarding your ${branding.name} application`,
        emailType: "application_rejected",
      });
      sendPush({
        userIds: [notify.userId],
        orgId,
        title: "Application Update",
        body: "Your application status has been updated",
        category: "application_rejected",
        data: { type: "application", id: applicationId },
      }).catch(pushNoop);
      break;
    }
    case "waitlisted": {
      await sendApplicantStatusEmail({
        to: notify.profileEmail,
        memberId: notify.userId,
        orgId,
        firstName,
        status: "waitlisted",
        templateId: "application_status_waitlisted",
        templateVars: { firstName },
        defaultSubject: `You're on the ${branding.name} waitlist`,
        emailType: "application_waitlisted",
      });
      sendPush({
        userIds: [notify.userId],
        orgId,
        title: "Application Update",
        body: "You've been added to the waitlist",
        category: "application_waitlisted",
        data: { type: "application", id: applicationId },
      }).catch(pushNoop);
      break;
    }
    case "invite_sent": {
      const interviewLink = `${getAppUrl()}/book/interview?applicationId=${applicationId}`;
      await sendApplicantStatusEmail({
        to: notify.profileEmail,
        memberId: notify.userId,
        orgId,
        firstName,
        status: "invite_sent",
        templateId: "application_status_invite",
        templateVars: { firstName, interviewLink },
        defaultSubject: `Let's Chat! Interview Invite for ${branding.name}`,
        emailType: "interview_invite",
        extras: { interviewLink },
      });
      sendPush({
        userIds: [notify.userId],
        orgId,
        title: "Interview Invitation",
        body: `Schedule your ${branding.name} interview`,
        category: "interview_invite",
        data: { type: "application", id: applicationId },
      }).catch(pushNoop);
      break;
    }
    default:
      // Non-notifying transitions (e.g. interviewed, interview_scheduled) have
      // no applicant-facing email in the internal actions either.
      break;
  }
}
