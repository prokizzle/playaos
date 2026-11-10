import type { Tx } from "@playa-os/db";
import { eventParticipations, memberCampYears } from "@playa-os/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";

import { APPROVAL_CONFIRMS, type ConfirmableStatus, seatEventOf } from "../participation/event-seats";
import { readReconciledEventParticipationFields } from "../participation/member-profile-read";
import { type ParticipationPatch, type ParticipationScope, writeParticipation } from "../participation/write";
import { releaseEventShiftSeats } from "../shifts/release-event-seats";

export interface ApprovalParticipationInput {
  orgId: string;
  profileId: string;
  /** The application's event; null for an annual application. */
  eventId: string | null;
  year: number;
  ticketStatus: string | null;
  buildAvailable: boolean | null;
  strikeAvailable: boolean | null;
}

/** The scope an approved application writes: its event, else its year (ADR-132). */
export function approvalScope(input: Pick<ApprovalParticipationInput, "eventId" | "year">): ParticipationScope {
  return input.eventId ? { eventId: input.eventId } : { year: input.year };
}

/** The participation values an application carries, under the annual field names. */
function applicationValues(input: ApprovalParticipationInput): ParticipationPatch {
  const ticketStatus =
    input.ticketStatus === "have_ticket" ? "have_ticket" : input.ticketStatus === "looking" ? "need_ticket" : null;
  return { ticketStatus, isBuildWeek: input.buildAvailable, isStrike: input.strikeAvailable };
}

/**
 * Write an approved applicant's participation through the shared writer (playa-0i3qp.11.5.3).
 *
 * - An event application creates a confirmed participation for its event. It writes no
 *   `member_camp_years` row itself; the writer mirrors one only when the event is its year's single
 *   legacy-mapped main event (ADR-128).
 * - An annual application writes the annual row, which the writer mirrors onto the year's main event.
 *
 * Approval confirms the participation: a new one is created confirmed, and an existing `pending` or
 * `waitlisted` one becomes `confirmed` (`APPROVAL_CONFIRMS`; the caller charged it a seat). Any other
 * status (withdrawn, declined, ...) is left alone.
 *
 * Only values the member has not set are written, as the old `coalesce` upsert did, so a repeated
 * approval changes nothing. For the year's main event "set" includes the annual values the writer
 * carries onto the event (`readReconciledEventParticipationFields`), so an annual answer is never
 * overwritten by the application's. The current values are read under the applicant's profile lock,
 * which the caller holds and which every participation writer takes first, so no writer can change
 * them between this read and the write.
 *
 * Lock order: the caller holds org, profiles, application and the seat event FOR UPDATE (it checked
 * capacity there with `assertEventSeats`). The writer then takes the
 * profile FOR UPDATE (an upgrade of the caller's NO KEY UPDATE), the member-year advisory lock, the
 * annual row, the event again (a no-op for its holder) and the participation. The member-year lock comes after the event
 * here, but it cannot close a cycle: every writer that takes that member's year lock takes that
 * member's profile first, and this transaction already holds it
 * (context/knowledge/patterns/event-row-lock-order.md).
 */
export async function writeApprovalParticipation(tx: Tx, input: ApprovalParticipationInput) {
  const scope = approvalScope(input);
  const current = await currentValues(tx, input);
  const patch = Object.fromEntries(
    Object.entries(applicationValues(input)).filter(([field, value]) => value != null && current[field] == null),
  ) as ParticipationPatch;
  return writeConfirmedParticipation(
    tx,
    { orgId: input.orgId, profileId: input.profileId, scope },
    patch,
    APPROVAL_CONFIRMS,
  );
}

/**
 * Write a participation as approved, the way approval and promote-to-active both do: create it
 * confirmed, or move an existing one in a `confirms` status (default `pending`) to `confirmed`, under
 * the participation row lock the writer took, in the same transaction. Any other status is left alone.
 *
 * The seat release runs after the final status is set: released while the row was still pending,
 * it would give up the shifts of a member this write is confirming. Callers check capacity
 * (`assertEventSeats`) with the event held FOR UPDATE before calling this.
 */
export async function writeConfirmedParticipation(
  tx: Tx,
  target: { orgId: string; profileId: string; scope: ParticipationScope },
  patch: ParticipationPatch,
  confirms: readonly ConfirmableStatus[] = ["pending"],
) {
  // `reconcile`: the status update below moves the row's updated_at, so the writer carries any newer
  // annual answer onto the event first (ADR-128), even when the patch is empty.
  const result = await writeParticipation(tx, target, patch, {
    create: "approved",
    deferSeatRelease: true,
    reconcile: true,
  });
  if (result.event.status !== "written") return result;
  await tx
    .update(eventParticipations)
    .set({ status: "confirmed", updatedAt: sql`now()` })
    .where(
      and(
        eq(eventParticipations.orgId, target.orgId),
        eq(eventParticipations.id, result.event.participationId),
        inArray(eventParticipations.status, [...confirms]),
      ),
    );
  await releaseEventShiftSeats(tx, {
    orgId: target.orgId,
    eventId: result.event.eventId,
    profileId: target.profileId,
  });
  return result;
}

/**
 * The values the member has set, which approval must not overwrite. For an event application, the
 * event's values after the writer carries the annual row onto it. For an annual application whose
 * year has a single main event, the annual row's values merged with that event's: the writer mirrors
 * the patch onto the event, so a `have_ticket` the event holds while the annual field is null must
 * also count as set (fill-only, playa-0i3qp.11.5.3).
 */
async function currentValues(tx: Tx, input: ApprovalParticipationInput): Promise<Record<string, unknown>> {
  const ids = { orgId: input.orgId, profileId: input.profileId };
  if (input.eventId) return readReconciledEventParticipationFields(tx, { ...ids, eventId: input.eventId });
  const annual = await readAnnualValues(tx, input);
  const mainEvent = await seatEventOf(tx, input.orgId, { eventId: null, year: input.year });
  if (!mainEvent) return annual;
  const event = await readReconciledEventParticipationFields(tx, { ...ids, eventId: mainEvent });
  return Object.fromEntries(
    Object.keys(applicationValues(input)).map((field) => [
      field,
      annual[field] ?? event[field as keyof typeof event] ?? null,
    ]),
  );
}

async function readAnnualValues(tx: Tx, input: ApprovalParticipationInput): Promise<Record<string, unknown>> {
  const [row] = await tx
    .select({
      ticketStatus: memberCampYears.ticketStatus,
      isBuildWeek: memberCampYears.isBuildWeek,
      isStrike: memberCampYears.isStrike,
    })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.orgId, input.orgId),
        eq(memberCampYears.userId, input.profileId),
        eq(memberCampYears.year, input.year),
      ),
    )
    .limit(1);
  return row ?? {};
}
