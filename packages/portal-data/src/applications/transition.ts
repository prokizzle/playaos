import {
  applicationAuditLogs,
  applications,
  commitments,
  memberCommitments,
  organizations,
  profiles,
} from "@playa-os/db/schema";
import type { Tx } from "@playa-os/db/tx";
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
import { ConflictError, EventFullError, EventReadOnlyError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { getOrgName } from "../config/org-branding";
import { getOrgBrandingExtras } from "../config/org-branding-extras";
import type { ApplicationAuditAction } from "../contracts/application-audit-actions";
import { definitionScope } from "../dues/definition-scope";
import { sendEmail } from "../email/client";
import { getEmailBaseDefaults } from "../email/email-content";
import { ApplicationStatusEmail, applicationStatusSubject } from "../email/templates/application-status";
import { assertEventWritable } from "../org/event-writable";
import { APPROVAL_CONFIRMS, assertEventSeats, seatEventOf } from "../participation/event-seats";
import { writeApprovalParticipation } from "./approval-participation";
import { getApplicationCapacity, getApprovedApplicationCount, getCampCapacity } from "./capacity";
import { selectNextInterviewer } from "./next-interviewer";
import { lockApplicationProfiles } from "./profile-write-lock";

/** Soft env-configured CAMP_CAPACITY was reached; distinct from the plan limit. */
class CampCapacityError extends Error {}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Transition targets that trigger an applicant notification email (PLA-710). */
const NOTIFIABLE_STATUSES = new Set<ApplicationStatus>(["invite_sent", "approved", "waitlisted", "rejected"]);

/**
 * `event_read_only`: the application belongs to an archived event (ADR-128/132: archived events
 * are read-only). Returned before any write; each adapter maps it to its read-only refusal.
 * `conflict`: the application's applicant or event changed between the unlocked read and the row
 * lock, so the profiles locked first are the wrong ones. Nothing was written; the caller may retry.
 * `event_full`: an approval would confirm a seat the event does not have (`EventFullError`). Nothing
 * was written; retrying will not help until a seat frees, the capacity rises, or the applicant is
 * waitlisted instead (playa-0i3qp.11.59).
 */
export type TransitionApplicationErrorCode =
  | "not_found"
  | "invalid_transition"
  | "capacity"
  | "event_read_only"
  | "event_full"
  | "conflict"
  | "internal";

export type TransitionApplicationSuccess = {
  applicationId: string;
  status: ApplicationStatus;
  previousStatus: ApplicationStatus;
  userId: string;
  profileName: string | null;
  profileEmail: string | null;
  assignedInterviewerId: string | null;
};

export type TransitionApplicationResult =
  | { ok: true; value: TransitionApplicationSuccess }
  | { ok: false; code: TransitionApplicationErrorCode; error: string };

interface PostTxNotify {
  userId: string;
  profileName: string | null;
  profileEmail: string | null;
  to: ApplicationStatus;
  previousStatus: ApplicationStatus;
  assignedInterviewerId: string | null;
}

/**
 * Generic, server-validated application status transition (PLA-489).
 *
 * Parameterized by `orgId` so it can be invoked from portal Server Actions, the
 * admin embed API, and MCP write tools. Every query + mutation is scoped to
 * `orgId`; an application in another org is unreachable (returns `not_found`).
 *
 * Optional `notify` sends a generic ApplicationStatusEmail after commit. Portal
 * admin Actions pass `notify: false` and send branded templates themselves.
 */
export async function transitionApplicationForOrg(input: {
  db: Tx | { transaction: Tx["transaction"] };
  orgId: string;
  applicationId: string;
  to: ApplicationStatus;
  actorProfileId: string;
  /** Rejection reason (persisted on the application) or waitlist note (audit only). */
  rejectionReason?: string;
  reason?: string;
  notify?: boolean;
  /** Explicit approve-and-activate workflow; ordinary approval stays approved. */
  activateMemberOnApproval?: boolean;
}): Promise<TransitionApplicationResult> {
  const { db, orgId, applicationId, to, actorProfileId } = input;
  const decisionReason = input.reason ?? input.rejectionReason;

  if (input.activateMemberOnApproval && to !== "approved") {
    return { ok: false, code: "invalid_transition", error: "Activation requires approval" };
  }

  let notify: PostTxNotify;
  try {
    notify = await db.transaction(async (tx) => {
      const [application] = await tx
        .select({
          userId: applications.userId,
          status: applications.status,
          agreesToPrinciples: applications.agreesToPrinciples,
          assignedInterviewerId: applications.assignedInterviewerId,
          commitmentValues: applications.commitmentValues,
          year: applications.year,
          eventId: applications.eventId,
          ticketStatus: applications.ticketStatus,
          buildAvailable: applications.buildAvailable,
          strikeAvailable: applications.strikeAvailable,
        })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      if (!application) {
        throw new ContractError("Application not found", "precondition");
      }

      const currentStatus = application.status as ApplicationStatus;

      // Resolved interviewer for the invite_sent transition: the pre-assigned one,
      // or an auto-assigned one via selectNextInterviewer(). Persisted below.
      let resolvedInterviewerId: string | null = application.assignedInterviewerId;

      // Server-validated transition against the canonical state machine.
      assertValidTransition(currentStatus, to);

      // Lock lattice (context/knowledge/patterns/event-row-lock-order.md): the org comes first.
      // An approval takes it FOR UPDATE below (capacity gate); every other transition takes it FOR
      // KEY SHARE now, before the event, so the audit INSERT's org foreign key cannot close a cycle
      // with participation confirmation (org FOR UPDATE, then event FOR UPDATE).
      if (to !== "approved") {
        await tx.execute(sql`SELECT id FROM ${organizations} WHERE id = ${orgId} FOR KEY SHARE`);
      }

      // Per-target business guards (surface as 400 alongside transition errors).
      if (to === "approved") {
        const approval = canApprove(currentStatus, application.agreesToPrinciples);
        if (!approval.allowed) {
          throw new ContractError(approval.reason ?? "Cannot approve application", "precondition");
        }
        // Capacity gate: serialize on the org row, then enforce both limits while
        // holding it. The soft CAMP_CAPACITY count MUST run inside this lock —
        // as a pre-check outside the transaction, concurrent approvals both read
        // the same count and commit past the cap.
        await tx.execute(sql`SELECT id FROM ${organizations} WHERE id = ${orgId} FOR UPDATE`);
        if (getCampCapacity() > 0) {
          // The cap counts the application's own scope, so two same-year events never share a count.
          const approvedCount = await getApprovedApplicationCount(
            orgId,
            tx,
            application.eventId ? { eventId: application.eventId } : { year: application.year },
          );
          const capacity = getApplicationCapacity(approvedCount);
          if (capacity.atCapacity) {
            throw new CampCapacityError(
              `Camp is at capacity (${capacity.current}/${capacity.limit}). Consider waitlisting instead.`,
            );
          }
        }
        await checkPlanLimit(orgId, "members", tx as Parameters<typeof checkPlanLimit>[2]);
      }
      if (to === "invite_sent") {
        const canInvite = canSendInterviewInvite(currentStatus);
        if (!canInvite.allowed) {
          throw new ContractError(canInvite.reason ?? "Cannot send interview invite", "precondition");
        }
        if (!resolvedInterviewerId) {
          // Takes no row locks, so it can run before the profile locks below.
          resolvedInterviewerId = await selectNextInterviewer(tx, orgId, {
            eventId: application.eventId,
            year: application.year,
          });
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

      // Profiles before the application row (context/knowledge/patterns/event-row-lock-order.md).
      // The applicant's profile is updated below, and the CAS sets `decision_made_by_user_id` or
      // `assigned_interviewer_id`, whose foreign keys take those profiles FOR KEY SHARE. Writers that
      // hold the applicant's profile and then reach the application (the member application routes,
      // a profile delete cascading to its applications, and promote-to-active, the interview booking
      // and the public cancellation, which lock the profiles first too) would deadlock with a
      // transition that took the application first. The profile lock dedupes and sorts, so a
      // self-review or self-assignment locks one row.
      const locked = await lockApplicationProfiles(tx, orgId, applicationId, [
        application.userId,
        actorProfileId,
        resolvedInterviewerId,
      ]);
      if (!locked.profiles.has(application.userId)) {
        throw new ContractError("Application not found", "precondition");
      }
      // The applicant was read unlocked above. If it changed, the wrong profile is locked: refuse
      // and let the caller retry rather than re-locking inside this transaction.
      if (locked.userId !== application.userId || locked.eventId !== (application.eventId ?? null)) {
        throw new ConflictError("Application changed while it was being updated");
      }
      // Archived events are read-only (ADR-128/132). The event row is read FOR SHARE here, in the
      // lattice order: after the org, the profiles and the application row, before any write. An
      // annual application (`event_id` null) is always writable.
      //
      // An approval confirms a seat, so it takes the event FOR UPDATE here instead, never SHARE then
      // UPDATE, and refuses a full event before any write (playa-0i3qp.11.5.3). For an annual
      // application that is the year's main event the writer mirrors onto.
      if (to === "approved") {
        await assertEventWritable(tx, orgId, application.eventId ?? null, { lock: "update" });
        const seatEvent = await seatEventOf(tx, orgId, {
          eventId: application.eventId ?? null,
          year: application.year,
        });
        if (seatEvent) await assertEventSeats(tx, orgId, seatEvent, [application.userId], APPROVAL_CONFIRMS);
      } else {
        await assertEventWritable(tx, orgId, application.eventId ?? null);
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
        if (input.activateMemberOnApproval) {
          assertValidProfileTransition("approved", "active");
          profileUpdate.status = "active";
        }
      }
      if (to === "rejected" && decisionReason) {
        appUpdate.rejectionReason = decisionReason;
      }
      if (to === "invite_sent") {
        appUpdate.reviewedAt = now;
        appUpdate.assignedInterviewerId = resolvedInterviewerId;
      }
      if (to === "interviewed") {
        appUpdate.interviewedAt = now;
      }

      // Compare-and-swap on `status`: only update if the application is still in
      // the status we validated against (`currentStatus`).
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

      // On approval, the member's participation goes through the shared writer in this transaction:
      // a confirmed participation for an event application, the annual row for an annual one
      // (playa-0i3qp.11.5.3). Its lock order is documented at writeApprovalParticipation.
      if (to === "approved") {
        await writeApprovalParticipation(tx, {
          orgId,
          profileId: application.userId,
          eventId: application.eventId ?? null,
          year: application.year,
          ticketStatus: application.ticketStatus,
          buildAvailable: application.buildAvailable,
          strikeAvailable: application.strikeAvailable,
        });

        // Seed member_commitments from values collected at apply time (PLA-682), in the same scope.
        // An event's rows reference its participation, so they come after the write above.
        await seedMemberCommitmentsFromApplication(tx, {
          orgId,
          memberId: application.userId,
          eventId: application.eventId ?? null,
          year: application.year,
          commitmentValues: (application.commitmentValues ?? {}) as Record<string, unknown>,
        });
      }

      // Postcondition: application + profile statuses are in sync.
      assertApplicationProfileSync(to, profileUpdate.status ?? to);

      const auditAction = auditActionForTransition(to);
      await tx.insert(applicationAuditLogs).values({
        applicationId,
        actorUserId: actorProfileId,
        action: auditAction,
        details: {
          ...(auditAction === "status_changed" ? { status: to } : {}),
          ...(decisionReason ? { reason: decisionReason } : {}),
          // Preserved from the pre-PLA-1003 portal action: approvals record the
          // dues link that was in effect at decision time.
          // Known gap (PLA-1101): this is the env-wide URL, same for every org, even though a
          // proper per-org Givebutter widget system already exists (givebutter_widgets, category
          // "donation"). Deliberately not converted here — resolving a public donation-page URL
          // from a widget config isn't guaranteed to exist for every org, so it needs a product
          // decision, not a mechanical prop-thread.
          ...(to === "approved" ? { payment_link: getCampBranding().givebutterUrl } : {}),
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
        previousStatus: currentStatus,
        assignedInterviewerId: to === "invite_sent" ? resolvedInterviewerId : application.assignedInterviewerId,
      };
    });
  } catch (err) {
    if (err instanceof EventReadOnlyError) {
      return { ok: false, code: "event_read_only", error: err.message };
    }
    // EventFullError is a ConflictError, but not a retryable one: map it first.
    if (err instanceof EventFullError) {
      return { ok: false, code: "event_full", error: err.message };
    }
    if (err instanceof ConflictError) {
      return { ok: false, code: "conflict", error: err.message };
    }
    if (err instanceof NotFoundError) {
      // The application was deleted between the unlocked read and the profile-first lock.
      return { ok: false, code: "not_found", error: "Application not found" };
    }
    if (err instanceof PlanLimitError || err instanceof CampCapacityError) {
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
    // Resolve the org's own name — the template otherwise falls back to a process-wide env
    // var, which is one value for every tenant and the literal "Camp" in production
    // (PLA-1048). Only the MCP approve tool and the embed API reach this path; the portal
    // Actions pass notify:false and send their own branded mail.
    const status = notify.to as "invite_sent" | "approved" | "waitlisted" | "rejected";
    const [campName, brandingExtras] = await Promise.all([getOrgName(orgId), getOrgBrandingExtras(orgId)]);
    sendEmail({
      to: notify.profileEmail,
      // Previously `""` with a comment claiming the template filled it in. Nothing did —
      // `sendEmail` passes `subject` through verbatim, so this path sent mail with an empty
      // subject line.
      subject: applicationStatusSubject(status, campName),
      react: ApplicationStatusEmail({
        firstName: notify.profileName ?? "",
        status,
        campName,
        instagramHandle: brandingExtras.instagramHandle ?? undefined,
        classifiedsUrl: brandingExtras.classifiedsUrl ?? undefined,
        // Without this BaseTemplate calls getEmailBaseDefaults() with no name, so the header
        // and footer revert to the env value even though the subject and body are branded.
        baseContent: getEmailBaseDefaults(campName),
      }),
      memberId: notify.userId,
      emailType: "application_status_notification",
      orgId,
    }).catch((err: unknown) => logError(err, { action: "transitionNotify", extra: { applicationId, to: notify.to } }));
  }

  return {
    ok: true,
    value: {
      applicationId,
      status: to,
      previousStatus: notify.previousStatus,
      userId: notify.userId,
      profileName: notify.profileName,
      profileEmail: notify.profileEmail,
      assignedInterviewerId: notify.assignedInterviewerId,
    },
  };
}

/** Seed validated commitment answers from the application onto the new member. */
async function seedMemberCommitmentsFromApplication(
  tx: Tx,
  input: {
    orgId: string;
    memberId: string;
    /** The application's event: its commitments and the member's event rows. Null: the year's. */
    eventId: string | null;
    year: number;
    commitmentValues: Record<string, unknown>;
  },
): Promise<void> {
  // `commitmentValues` is a jsonb blob whose keys are not schema-constrained to
  // UUIDs, so a legacy/malformed key would make `inArray` blow up the whole
  // approval with "invalid input syntax for type uuid". Non-UUID keys have no
  // matching commitment row anyway, so drop them before querying.
  const commitmentIds = Object.keys(input.commitmentValues).filter((id) => UUID_PATTERN.test(id));
  if (commitmentIds.length === 0) return;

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
        eq(commitments.orgId, input.orgId),
        // The event's own definitions plus reusable org ones, as the member trigger allows (ADR-129).
        definitionScope(commitments, { eventId: input.eventId, year: input.year }),
        eq(commitments.isActive, true),
      ),
    );
  const defById = new Map(defs.map((d) => [d.id, d]));

  for (const [commitmentId, raw] of Object.entries(input.commitmentValues)) {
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
    const set = { value, updatedAt: new Date().toISOString() };
    const insert = tx.insert(memberCommitments);
    if (input.eventId) {
      await insert
        .values({
          orgId: input.orgId,
          memberId: input.memberId,
          commitmentId,
          value,
          eventId: input.eventId,
          year: null,
        })
        .onConflictDoUpdate({
          target: [
            memberCommitments.orgId,
            memberCommitments.eventId,
            memberCommitments.memberId,
            memberCommitments.commitmentId,
          ],
          targetWhere: isNotNull(memberCommitments.eventId),
          set,
        });
      continue;
    }
    await insert
      .values({ orgId: input.orgId, memberId: input.memberId, commitmentId, value, year: input.year })
      .onConflictDoUpdate({
        target: [
          memberCommitments.orgId,
          memberCommitments.memberId,
          memberCommitments.commitmentId,
          memberCommitments.year,
        ],
        targetWhere: isNull(memberCommitments.eventId),
        set,
      });
  }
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
    case "waitlisted":
      return "waitlisted";
    case "invite_sent":
      return "interview_invite_sent";
    case "interviewed":
      return "interview_completed";
    default:
      return "status_changed";
  }
}
