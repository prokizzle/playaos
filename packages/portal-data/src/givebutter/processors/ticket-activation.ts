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
import { duesPayments, eventMemberDuesStatus, profiles } from "@playa-os/db/schema";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { flagPaymentMarker, paymentMarkerKey, resolvePaymentMarker } from "../../payments/attribution-markers";
import { applyProfileLifecycle } from "../../payments/dues-scope";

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
 * Activate `attendee` when the lifecycle gate finds a paid active-year ledger (ADR-132 amendment,
 * playa-0i3qp.11.28). Payment status counts only succeeded payments, net of refunds. Callers must not pass an unresolved campaign
 * attribution: such a line belongs to no dues scope and never activates anyone.
 * Returns true when the profile was activated.
 */
export async function activateAttendeeIfDuesCovered(
  tx: Tx,
  scope: DuesScope,
  attendee: TicketAttendee,
  paymentId: string,
): Promise<boolean> {
  return (await activateOrFlagAttendee(tx, scope, attendee, paymentId)) === "activated";
}

type AttendeeOutcome = "activated" | "skipped" | "flagged";

async function activateOrFlagAttendee(
  tx: Tx,
  scope: DuesScope,
  attendee: TicketAttendee,
  paymentId: string,
): Promise<AttendeeOutcome> {
  const { orgId, eventId, year } = scope;
  // The annual path has nothing to flag, so skip its lookup for anyone who cannot be activated.
  if (!eventId && attendee.status !== "approved") return "skipped";
  if (eventId) {
    const [participant] = await tx
      .select({ userId: eventMemberDuesStatus.userId })
      .from(eventMemberDuesStatus)
      .where(
        and(
          eq(eventMemberDuesStatus.orgId, orgId),
          eq(eventMemberDuesStatus.eventId, eventId),
          eq(eventMemberDuesStatus.userId, attendee.id),
        ),
      );
    // event_member_dues_status is built from event_participations, so no row means the
    // attendee does not participate in this event. A ticket purchase never creates a
    // participation (ADR-129); flag it for an admin instead of skipping silently, whatever
    // the profile status (an invited attendee or an already-active member is flagged too).
    if (!participant) {
      await flagTicketWithoutParticipation(tx, { orgId, eventId, profileId: attendee.id, paymentId });
      return "flagged";
    }
  }

  // Only an approved applicant can be auto-activated (PLA-1068). It also keeps a replay
  // idempotent: an already-active attendee is skipped.
  if (attendee.status !== "approved") return "skipped";

  // The one lifecycle gate shared with manual payment and refund (playa-0i3qp.11.28): it locks
  // the profile, skips a ledger outside the active year (`not_current_ledger`, so a payment
  // toward a past year no longer promotes), requires a confirmed participation for an event, and
  // promotes only when a paid active-year ledger exists. We deliberately do NOT assert
  // application<->profile sync here: this is a dues side-effect, and a postcondition throw would
  // roll back the whole transaction, including the dues line just recorded (Cursor review on #1032).
  const activated = await applyProfileLifecycle(tx, orgId, eventId ? { year, eventId } : { year }, {
    action: "givebutterTicketActivation",
    memberId: attendee.id,
    to: "active",
  });
  return activated ? "activated" : "skipped";
}

/**
 * Re-check every attendee whose ticket line on `paymentId` belongs to `scope`. The payer may
 * be a nonmember buying for members, so attendees come from the ticket lines, never the
 * payer. A line outside the scope (still unresolved, or another event) activates no one.
 *
 * Activation stays in this scope, but the payment's one ticket-activation marker covers every
 * scope: it closes (playa-0i3qp.11.69) only when no attendee here was flagged and every
 * event-ticket line in any other event has a participation too. A single ticket delivery
 * (process-ticket.ts) never closes it: other attendees may still lack one.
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

  let flagged = false;
  for (const attendeeId of attendeeIds) {
    const [attendee] = await tx
      .select({ id: profiles.id, status: profiles.status })
      .from(profiles)
      .where(and(eq(profiles.id, attendeeId), eq(profiles.orgId, scope.orgId)));
    if (attendee && (await activateOrFlagAttendee(tx, scope, attendee, paymentId)) === "flagged") flagged = true;
  }
  if (flagged || (await hasEventTicketWithoutParticipation(tx, scope, paymentId))) return;
  await resolvePaymentMarker(tx, scope.orgId, paymentMarkerKey("ticket-activation", paymentId));
}

/**
 * True when an event-ticket line of `paymentId` outside `scope` names an attendee with no
 * participation in that line's event. Lines in `scope` were just checked by the caller.
 */
async function hasEventTicketWithoutParticipation(tx: Tx, scope: DuesScope, paymentId: string): Promise<boolean> {
  const lines = await tx
    .select({ eventId: duesPayments.eventId, userId: duesPayments.userId })
    .from(duesPayments)
    .where(
      and(
        eq(duesPayments.paymentId, paymentId),
        eq(duesPayments.orgId, scope.orgId),
        isNotNull(duesPayments.givebutterTicketId),
        isNotNull(duesPayments.eventId),
        isNotNull(duesPayments.userId),
      ),
    );
  for (const { eventId, userId } of lines) {
    if (!eventId || !userId || eventId === scope.eventId) continue;
    const [participant] = await tx
      .select({ userId: eventMemberDuesStatus.userId })
      .from(eventMemberDuesStatus)
      .where(
        and(
          eq(eventMemberDuesStatus.orgId, scope.orgId),
          eq(eventMemberDuesStatus.eventId, eventId),
          eq(eventMemberDuesStatus.userId, userId),
        ),
      );
    if (!participant) return true;
  }
  return false;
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
  await flagPaymentMarker(tx, {
    orgId: input.orgId,
    markerKey: paymentMarkerKey("ticket-activation", input.paymentId),
    reason: EVENT_TICKET_NO_PARTICIPATION_REASON,
  });

  const context = {
    action: "givebutter.ticket_activation",
    extra: { ...input, reason: EVENT_TICKET_NO_PARTICIPATION_REASON },
  };
  logWarning("Paid Givebutter event ticket for an attendee without event participation", context);
  logError(new Error(`Givebutter ticket activation skipped: ${EVENT_TICKET_NO_PARTICIPATION_REASON}`), context);
}
