/**
 * Ticket-attendee auto-activation, shared by both Givebutter processors (ADR-129).
 *
 * ticket.created and transaction.succeeded for one purchase arrive in either order. The
 * ticket processor activates its attendee when the dues are already covered; when the
 * ticket wins the race the payment is still pending with no campaign identity, so it
 * cannot. transaction.succeeded then settles and attributes the payment and re-checks
 * every ticket-linked attendee here, so both delivery orders end in the same state.
 */

import type { dbAdmin as DbType } from "@playa-os/db/client";
import {
  duesPayments,
  eventMemberDuesStatus,
  memberDuesStatus,
  profiles,
  transactionReconciliationSkipped,
} from "@playa-os/db/schema";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";

type Tx = Parameters<Parameters<typeof DbType.transaction>[0]>[0];

export interface TicketAttendee {
  id: string;
  status: string | null;
}

/** Marker reason for a paid event ticket whose attendee has no participation in that event. */
export const EVENT_TICKET_NO_PARTICIPATION_REASON = "event_ticket_no_participation";

/** A resolved dues scope: an event, or the annual `year` when `eventId` is null. */
export interface DuesScope {
  orgId: string;
  eventId: string | null;
  year: number;
}

/**
 * Activate `attendee` when base dues are covered in `scope`. The dues views only report
 * hasPaidBaseDues from succeeded payments. Callers must not pass an unresolved campaign
 * attribution: such a line belongs to no dues scope and never activates anyone.
 * Returns true when the profile was activated.
 */
export async function activateAttendeeIfDuesCovered(
  tx: Tx,
  scope: DuesScope,
  attendee: TicketAttendee,
  paymentId: string,
): Promise<boolean> {
  const { orgId, eventId, year } = scope;
  // The annual path has nothing to flag, so skip its lookup for anyone who cannot be activated.
  if (!eventId && attendee.status !== "approved") return false;
  const [duesStatus] = eventId
    ? await tx
        .select({ hasPaidBaseDues: eventMemberDuesStatus.hasPaidBaseDues })
        .from(eventMemberDuesStatus)
        .where(
          and(
            eq(eventMemberDuesStatus.orgId, orgId),
            eq(eventMemberDuesStatus.eventId, eventId),
            eq(eventMemberDuesStatus.userId, attendee.id),
          ),
        )
    : await tx
        .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
        .from(memberDuesStatus)
        .where(
          and(
            eq(memberDuesStatus.userId, attendee.id),
            eq(memberDuesStatus.orgId, orgId),
            eq(memberDuesStatus.year, year),
          ),
        );
  // event_member_dues_status is built from event_participations, so no row means the
  // attendee does not participate in this event. A ticket purchase never creates a
  // participation (ADR-129); flag it for an admin instead of skipping silently, whatever
  // the profile status (an invited attendee or an already-active member is flagged too).
  if (eventId && !duesStatus) {
    await flagTicketWithoutParticipation(tx, { orgId, eventId, profileId: attendee.id, paymentId });
    return false;
  }

  // Only an approved applicant can be auto-activated (PLA-1068) — matches the guard in
  // admin/payments/actions.ts. A prior `!== "active"` check activated ANY non-active
  // status, including a still-pending applicant who happened to pay before approval.
  // It also keeps a replay idempotent: an already-active attendee is skipped.
  if (attendee.status !== "approved") return false;
  if (duesStatus?.hasPaidBaseDues !== true) return false;

  // Activate the profile only. We deliberately do NOT assert application↔profile sync
  // here: this is a dues side-effect, and a postcondition throw would roll back the
  // whole transaction — including the dues line just recorded (Cursor review on #1032).
  await tx
    .update(profiles)
    .set({ status: "active", role: "member" })
    .where(and(eq(profiles.id, attendee.id), eq(profiles.orgId, orgId)));
  return true;
}

/**
 * Re-check every attendee whose ticket line on `paymentId` belongs to `scope`. The payer may
 * be a nonmember buying for members, so attendees come from the ticket lines, never the
 * payer. A line outside the scope (still unresolved, or another event) activates no one.
 */
export async function activateTicketAttendees(tx: Tx, scope: DuesScope, paymentId: string): Promise<void> {
  const ticketLines = await tx
    .select({ userId: duesPayments.userId })
    .from(duesPayments)
    .where(
      and(
        eq(duesPayments.paymentId, paymentId),
        eq(duesPayments.orgId, scope.orgId),
        isNotNull(duesPayments.givebutterTicketId),
        scope.eventId
          ? eq(duesPayments.eventId, scope.eventId)
          : and(isNull(duesPayments.eventId), eq(duesPayments.year, scope.year)),
      ),
    );
  const attendeeIds = new Set(ticketLines.flatMap((line) => (line.userId ? [line.userId] : [])));

  for (const attendeeId of attendeeIds) {
    const [attendee] = await tx
      .select({ id: profiles.id, status: profiles.status })
      .from(profiles)
      .where(and(eq(profiles.id, attendeeId), eq(profiles.orgId, scope.orgId)));
    if (attendee) await activateAttendeeIfDuesCovered(tx, scope, attendee, paymentId);
  }
}

interface TicketWithoutParticipation {
  orgId: string;
  eventId: string;
  profileId: string;
  paymentId: string;
}

/**
 * Durable admin-facing marker, idempotent per payment (a redelivery only bumps
 * last_seen_at), plus a warning and a Sentry event. The admin fix path is participation
 * status management (playa-0i3qp.17).
 */
async function flagTicketWithoutParticipation(tx: Tx, input: TicketWithoutParticipation): Promise<void> {
  await tx
    .insert(transactionReconciliationSkipped)
    .values({
      orgId: input.orgId,
      markerKey: `ticket-activation:${input.paymentId}`,
      reason: EVENT_TICKET_NO_PARTICIPATION_REASON,
    })
    .onConflictDoUpdate({
      target: [transactionReconciliationSkipped.orgId, transactionReconciliationSkipped.markerKey],
      set: { lastSeenAt: sql`now()` },
    });

  const context = {
    action: "givebutter.ticket_activation",
    extra: { ...input, reason: EVENT_TICKET_NO_PARTICIPATION_REASON },
  };
  logWarning("Paid Givebutter event ticket for an attendee without event participation", context);
  logError(new Error(`Givebutter ticket activation skipped: ${EVENT_TICKET_NO_PARTICIPATION_REASON}`), context);
}
