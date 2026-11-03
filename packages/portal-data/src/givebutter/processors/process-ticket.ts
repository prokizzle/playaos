/**
 * Givebutter ticket.created processor (PLA-529).
 *
 * Re-homed from the deleted root webhook handler (src/lib/webhooks/givebutter.ts,
 * removed in #575) into the portal-data package, matching the deps-injection shape of
 * apply-refund.ts so it can be unit-tested without reaching Postgres.
 *
 * The fix (PLA-529, parity with waffles-admin #286): Givebutter emits
 * transaction.succeeded BEFORE ticket.created (~2-5s gap), so the payment row often
 * already exists with payment_status="succeeded" by the time the ticket arrives. The
 * processor therefore FINDS the payment first and only INSERTs when absent — it never
 * upserts, so a succeeded status is never clobbered back to "pending".
 *
 * When the ticket email matches no profile in the org, the processor reports
 * ATTENDEE_NOT_FOUND_ERROR rather than creating a member — the webhook receiver owns
 * member auto-creation + invite (PLA-530), which needs a Supabase auth user (an external
 * write) and must therefore run outside this dues transaction.
 */

import type { dbAdmin as DbType } from "@playa-os/db/client";
import { duesPayments, payments, profiles } from "@playa-os/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import { matchByEmail } from "../../members/email-match";
import { linkInboxRefundsToPayment } from "../../payments/refund-inbox";
import {
  categorizeLineItem,
  determineDuesType,
  resolveGivebutterCampaignAttribution,
  resolveTierDues,
} from "./dues-helpers";
import { activateAttendeeIfDuesCovered } from "./ticket-activation";
import { lockGivebutterTransaction, lockPaymentRow } from "./transaction-lock";

/**
 * Returned when the ticket email matches no profile in the org. The webhook receiver
 * creates the member (Supabase auth user + profile) and retries the event on this signal
 * (PLA-530).
 */
export const ATTENDEE_NOT_FOUND_ERROR = "Profile not found for attendee";

/**
 * Returned when more than one profile in the org matches the ticket email — exactly, or
 * as Gmail dot-variants of each other (PLA-1186). Picking one could credit dues to the
 * wrong person, so nothing is written; the receiver acks and must NOT create a member,
 * which would add yet another variant.
 */
export const ATTENDEE_AMBIGUOUS_ERROR = "Multiple profiles match attendee email";

/**
 * Returned when the (globally-unique) transaction id already maps to a payment owned by a
 * different org — a config anomaly that won't resolve on retry, so the receiver acks it.
 */
export const PAYMENT_ORG_MISMATCH_ERROR = "Payment belongs to a different org";

export interface TicketDeps {
  db: typeof DbType;
}

export interface TicketOptions {
  /**
   * Record against this profile instead of resolving the attendee by email. The webhook
   * receiver passes it after creating or linking the member: a linked membership can
   * already exist with a different profile email, so re-matching on the ticket email
   * would miss and the dues would be acked away as attendee-not-found (#1954 review).
   * The profile must belong to `orgId`.
   */
  attendeeProfileId?: string;
}

export interface TicketResult {
  success: boolean;
  userId?: string;
  category?: string;
  error?: string;
}

export interface GivebutterTicketPayload {
  event: "ticket.created";
  data: {
    id: string;
    email: string;
    price: number; // dollars (not cents)
    title: string;
    created_at: string;
    transaction_id: string;
  };
}

/**
 * Process a verified Givebutter ticket.created event for `orgId`: link/record the
 * dues line for the attendee and auto-activate them once base dues are covered,
 * without ever overwriting an already-succeeded payment.
 */
export async function processGivebutterTicket(
  deps: TicketDeps,
  payload: GivebutterTicketPayload,
  orgId: string,
  options: TicketOptions = {},
): Promise<TicketResult> {
  const { db } = deps;

  try {
    return await db.transaction(async (tx) => {
      // 0. Serialize with any other delivery touching this transaction (PLA-1186).
      await lockGivebutterTransaction(tx, payload.data.transaction_id);

      // 1. Resolve the ticket attendee within the org. profiles is tenant-scoped and
      //    emails can collide across orgs, so the org filter is required. Gmail
      //    dot-variants resolve to the same member (PLA-1186). A caller that already
      //    resolved the member passes its profile id instead.
      const { attendeeProfileId } = options;
      const attendeeMatch = attendeeProfileId
        ? await tx
            .select({ id: profiles.id, status: profiles.status })
            .from(profiles)
            .where(and(eq(profiles.id, attendeeProfileId), eq(profiles.orgId, orgId)))
            .then(([row]) => (row ? { kind: "match" as const, row } : { kind: "none" as const }))
        : await matchByEmail(payload.data.email, profiles.email, (condition) =>
            tx
              .select({ id: profiles.id, status: profiles.status })
              .from(profiles)
              .where(and(condition, eq(profiles.orgId, orgId))),
          );

      if (attendeeMatch.kind === "ambiguous") {
        return { success: false, error: ATTENDEE_AMBIGUOUS_ERROR };
      }
      if (attendeeMatch.kind === "none") {
        // The webhook receiver creates the member (auth user + profile) and retries on this
        // signal (PLA-530); the processor never creates a member inside the dues transaction.
        return { success: false, error: ATTENDEE_NOT_FOUND_ERROR };
      }
      const attendee = attendeeMatch.row;

      // 2. Find-or-create the payment. transaction.succeeded usually arrives first and
      //    sets status="succeeded"; we must NOT overwrite it, so find first and insert
      //    only when absent (PLA-529). givebutter_transaction_id is GLOBALLY unique, so
      //    look it up by that key alone — an org-scoped read would miss a row owned by
      //    another org, then collide on the global insert and dead-loop (Sentry review).
      const findPayment = () =>
        tx.query.payments.findFirst({
          where: (p, ops) => ops.eq(p.givebutterTransactionId, payload.data.transaction_id),
          columns: { id: true, orgId: true, givebutterCampaignId: true },
        });

      let payment = await findPayment();

      if (!payment) {
        const inserted = await tx
          .insert(payments)
          .values({
            orgId,
            userId: attendee.id,
            givebutterTransactionId: payload.data.transaction_id,
            amount: "0", // updated by transaction.succeeded
            paymentMethod: "pending",
            paymentStatus: "pending",
            paymentDate: payload.data.created_at,
          })
          .onConflictDoNothing({ target: payments.givebutterTransactionId })
          .returning({ id: payments.id, orgId: payments.orgId, givebutterCampaignId: payments.givebutterCampaignId });

        // A concurrent ticket/transaction insert won the global-unique race — re-read it.
        payment = inserted[0] ?? (await findPayment());
      }

      if (!payment) {
        return { success: false, error: "Failed to find or create payment for transaction" };
      }

      // The transaction id is global; never read or mutate a payment owned by another org.
      // A mismatch is a config anomaly that won't resolve on retry, so it is acked, not 500'd.
      if (payment.orgId !== orgId) {
        return { success: false, error: PAYMENT_ORG_MISMATCH_ERROR };
      }
      await linkInboxRefundsToPayment(tx, orgId, String(payload.data.transaction_id), payment.id);

      // Hold the payment row lock the refund RPC also takes. Either a refund already
      // committed, so a dues line created below must be born refunded, or the refund waits
      // for this commit and then marks that line refunded with the rest.
      const locked = await lockPaymentRow(tx, payment.id);
      // The row was found or inserted in this transaction, so it should always be there. If it is
      // not, fail and retry rather than guess "not refunded" — same guard as process-payment.ts.
      if (!locked) {
        return { success: false, error: "Failed to find or create payment for transaction" };
      }
      const paymentRefunded = locked.paymentStatus === "refunded";

      // ticket.created carries no campaign id; the campaign arrives with transaction.succeeded.
      // When the ticket wins the race the payment is still pending with no campaign identity,
      // so the line stays unresolved: no tier, no year, no activation from unrelated dues.
      // transaction.succeeded re-attributes it by payment + description once settled. A settled
      // payment without a campaign is a genuine no-campaign transaction and stays legacy annual.
      const awaitingCampaign = !payment.givebutterCampaignId && locked.paymentStatus === "pending";
      const campaignAttribution = awaitingCampaign
        ? { eventId: null, unresolved: true }
        : await resolveGivebutterCampaignAttribution(tx, payment.givebutterCampaignId, orgId);
      const eventId = campaignAttribution.eventId;

      // 3. Record the dues line. Derive the year from the ticket timestamp, not the
      //    server clock — a delayed or retried webhook must write the correct dues-year.
      const category = categorizeLineItem(payload.data.title);
      const rawDuesType = determineDuesType(payload.data.title);
      const year = new Date(payload.data.created_at).getUTCFullYear();
      const { duesType, feeTierId } = campaignAttribution.unresolved
        ? { duesType: rawDuesType, feeTierId: null }
        : await resolveTierDues(tx, rawDuesType, year, orgId, eventId);
      const duesYear = eventId || campaignAttribution.unresolved ? null : year;

      const [existingByTicket] = await tx
        .select({ id: duesPayments.id })
        .from(duesPayments)
        .where(and(eq(duesPayments.givebutterTicketId, payload.data.id), eq(duesPayments.orgId, orgId)));

      if (existingByTicket) {
        // Already recorded by ticket id — refresh the attendee in case it was a placeholder.
        await tx
          .update(duesPayments)
          .set({
            userId: attendee.id,
            eventId,
            feeTierId: feeTierId ?? null,
            year: duesYear,
          })
          .where(and(eq(duesPayments.id, existingByTicket.id), eq(duesPayments.orgId, orgId)));
      } else {
        // Atomically claim an UNLINKED placeholder (same payment + description, no ticket
        // id yet). The `givebutter_ticket_id IS NULL` guard in the WHERE clause means two
        // concurrent ticket webhooks cannot both claim the same row — the first claims it,
        // the second matches zero rows and falls through to insert.
        const claimed = await tx
          .update(duesPayments)
          .set({
            userId: attendee.id,
            givebutterTicketId: payload.data.id,
            quantity: 1,
            eventId,
            feeTierId: feeTierId ?? null,
            year: duesYear,
          })
          .where(
            and(
              eq(duesPayments.paymentId, payment.id),
              eq(duesPayments.description, payload.data.title),
              isNull(duesPayments.givebutterTicketId),
              eq(duesPayments.orgId, orgId),
            ),
          )
          .returning({ id: duesPayments.id });

        if (claimed.length === 0) {
          // No placeholder available — the ticket arrived before the transaction, or a
          // concurrent claim took it. Create a fresh dues line. givebutter_ticket_id is
          // globally unique, so guard the insert: a concurrent or cross-org row with the
          // same ticket id makes this a no-op rather than a unique-violation 500 (Sentry).
          await tx
            .insert(duesPayments)
            .values({
              orgId,
              paymentId: payment.id,
              eventId,
              userId: attendee.id,
              description: payload.data.title,
              itemType: "ticket",
              price: String(payload.data.price),
              discount: "0", // updated by transaction.succeeded
              total: String(payload.data.price), // updated by transaction.succeeded
              quantity: 1,
              category,
              givebutterTicketId: payload.data.id,
              duesType,
              feeTierId: feeTierId ?? undefined,
              year: duesYear,
              refunded: paymentRefunded,
            })
            .onConflictDoNothing({ target: duesPayments.givebutterTicketId });
        }
      }

      // 4. Auto-activate the attendee once base dues are covered (ticket-activation.ts).
      //    Event tickets read the event's dues status; annual tickets keep the annual view.
      //    An unresolved campaign line belongs to no dues scope, so it never activates anyone;
      //    transaction.succeeded re-checks this attendee once it attributes the payment.
      if (!campaignAttribution.unresolved) {
        await activateAttendeeIfDuesCovered(tx, { orgId, eventId, year }, attendee, payment.id);
      }

      return { success: true, userId: attendee.id, category };
    });
  } catch {
    // Don't surface internal error details (DB/constraint info) to the caller.
    return { success: false, error: "Ticket processing failed" };
  }
}
