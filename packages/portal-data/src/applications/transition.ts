import { applicationAuditLogs, applications, memberCampYears, organizations, profiles } from "@playa-os/db/schema";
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
import { checkPlanLimit, PlanLimitError, type Tx } from "@playa-os/portal-data/gates/plan-limits";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, sql } from "drizzle-orm";

import type { ApplicationAuditAction } from "../contracts/application-audit-actions";
import { sendEmail } from "../email/client";
import { ApplicationStatusEmail } from "../email/templates/application-status";

/** Transition targets that trigger an applicant notification email (PLA-710). */
const NOTIFIABLE_STATUSES = new Set<ApplicationStatus>(["invite_sent", "approved", "waitlisted", "rejected"]);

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
  db: Tx | { transaction: Tx["transaction"] };
  orgId: string;
  applicationId: string;
  to: ApplicationStatus;
  actorProfileId: string;
  rejectionReason?: string;
  notify?: boolean;
}): Promise<TransitionApplicationResult> {
  const { db, orgId, applicationId, to, actorProfileId } = input;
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

      // Compare-and-swap on `status`: only update if the application is still in
      // the status we validated against (`currentStatus`). The approve path locks
      // the org row (FOR UPDATE) but not the application row, and the tx runs at
      // READ COMMITTED — so a concurrent decision on the same application could
      // otherwise slip past the pre-lock `assertValidTransition` snapshot and
      // re-write an already-decided row, duplicating the audit entry + applicant
      // email. If the CAS matches zero rows we lost that race; abort as an
      // invalid transition instead.
      const [updatedApplication] = await tx
        .update(applications)
        .set(appUpdate)
        .where(
          and(
            eq(applications.id, applicationId),
            eq(applications.orgId, orgId),
            eq(applications.status, currentStatus),
          ),
        )
        .returning({ id: applications.id });

      if (!updatedApplication) {
        throw new ContractError("Application was already updated", "precondition");
      }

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

  // Dispatch transition notification email when the admin opts in (PLA-710).
  if (input.notify && notify.profileEmail && NOTIFIABLE_STATUSES.has(notify.to)) {
    sendEmail({
      to: notify.profileEmail,
      subject: "", // template fills subject from brand config
      react: ApplicationStatusEmail({
        firstName: notify.profileName ?? "",
        status: notify.to as "invite_sent" | "approved" | "waitlisted" | "rejected",
      }),
      memberId: notify.userId,
      emailType: "application_status_notification",
      orgId,
    }).catch((err: unknown) => logError(err, { action: "transitionNotify", extra: { applicationId, to: notify.to } }));
  }

  return { ok: true, value: { applicationId, status: to } };
}

// Transition targets → an audit action. Typed against the contract (PLA-980) so a target
// mapped to an unknown value fails to compile rather than aborting the transaction this
// insert shares with the status update.
function auditActionForTransition(to: ApplicationStatus): ApplicationAuditAction {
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
