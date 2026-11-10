/**
 * Givebutter transaction.succeeded processor (PLA-823, completing PLA-656).
 *
 * Re-homed from the deleted root webhook handler (src/lib/webhooks/givebutter.ts,
 * removed in #575) into portal-data, matching the deps-injection shape of
 * process-ticket.ts so it can be unit-tested without reaching Postgres.
 *
 * In scope: payment recording (payments + dues_payments line items) and add-on purchase
 * verification (member_add_ons via add_ons.external_ref where purchase_method='givebutter'),
 * all idempotent.
 *
 * REFUNDS are NOT handled here — they have a separate, canonical path (PLA-720): the
 * givebutter_refund pgmq queue → apply_givebutter_refund RPC / applyRefund. (That path does
 * not yet reverse member_add_ons, and the webhook→queue enqueue for refunds is a separate
 * gap — both tracked in PLA-824.)
 *
 * OUT OF SCOPE (intentionally omitted — the deleted handler fired these but they depend on
 * now-removed root infra or are separable concerns, tracked in PLA-824): transactional
 * emails, the webhook side-effect queue, push notifications, analytics, scholarship/discount
 * reconciliation, bike-rental deposit reversal, member (de)activation cascade, and the SDK
 * custom-field profile-id fast-path. The org-scoped email lookup is the canonical
 * payer-resolution path and is preserved.
 */

import type { dbAdmin as DbType } from "@playa-os/db/client";
import { addOns, duesPayments, eventParticipations, memberAddOns, payments, profiles } from "@playa-os/db/schema";
import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";

import { PAYMENT_STATUSES } from "../../contracts/dues";
import { definitionScope } from "../../dues/definition-scope";
import { matchByEmail } from "../../members/email-match";
import { linkInboxRefundsToPayment } from "../../payments/refund-inbox";
import { findPaymentReversal } from "../../payments/reversal-guard";
import { logRevokedAddOnCredits, type RevokedAddOnCredit, revokeRescopedAddOnCredits } from "./addon-rescope";
import {
  categorizeLineItem,
  determineDuesType,
  resolveGivebutterCampaignAttribution,
  resolveTierDues,
} from "./dues-helpers";
import { flagUnresolvedAttribution, resolveUnresolvedAttribution } from "./event-attribution";
import { activateTicketAttendees } from "./ticket-activation";
import { lockGivebutterTransaction, lockPaymentRow } from "./transaction-lock";

/** Returned when the payer email matches no profile in the org — won't resolve on retry, so acked. */
export const PAYER_NOT_FOUND_ERROR = "Profile not found for payer";

/** Returned when the globally-unique transaction id maps to a payment owned by another org. */
export const PAYMENT_ORG_MISMATCH_ERROR = "Payment belongs to a different org";

/** Returned when the payload's payment status is not a known value — won't resolve on retry, so acked. */
export const INVALID_PAYMENT_STATUS_ERROR = "Invalid payment status";

/** Returned when created_at is malformed (→ NaN year) — won't resolve on retry, so acked. */
export const INVALID_PAYLOAD_ERROR = "Invalid webhook payload";

export interface PaymentDeps {
  db: typeof DbType;
}

export interface PaymentResult {
  success: boolean;
  userId?: string | null;
  /** `true` for a refunded payment; `"reversed"` for one a void or manual refund reversed. */
  skipped?: true | "reversed";
  /**
   * Set when the payer email matched more than one profile (exactly, or as Gmail
   * dot-variants — PLA-1186). The payment is recorded unattributed, like a public payer,
   * rather than credited to a guess; the receiver logs it for an admin to reconcile.
   */
  ambiguousPayer?: true;
  error?: string;
}

interface GivebutterLineItem {
  type: string;
  subtype?: string;
  description: string;
  price: number; // dollars (not cents)
  discount: number; // dollars (not cents)
  total: number; // dollars (not cents)
  quantity: number;
}

interface GivebutterTransaction {
  id: string;
  amount: number;
  line_items: GivebutterLineItem[];
  captured_at?: string | null;
  /** Set when the transaction was refunded — the webhook route routes these to the PLA-720
   * refund queue (PLA-824); this processor only records non-refunded transactions. */
  refunded?: boolean;
}

export interface GivebutterPaymentPayload {
  event: string; // "transaction.succeeded"
  data: {
    id: string;
    amount: number;
    email: string;
    first_name: string;
    last_name: string;
    payment_method: string;
    status: string;
    created_at: string;
    campaign_id?: string | number | null;
    custom_fields?: Record<string, string>;
    transactions?: GivebutterTransaction[];
  };
}

/**
 * Process a verified Givebutter transaction.succeeded event for `orgId`: record the
 * payment + its dues line items and credit any matching add-on purchases to member_add_ons.
 */
export async function processGivebutterPayment(
  deps: PaymentDeps,
  payload: GivebutterPaymentPayload,
  orgId: string,
): Promise<PaymentResult> {
  const { db } = deps;

  try {
    // Derive the dues-year from the transaction timestamp so delayed/retried webhooks
    // bucket into the correct camp-year even across a calendar boundary.
    const currentYear = new Date(payload.data.created_at).getUTCFullYear();
    if (Number.isNaN(currentYear)) {
      // A malformed created_at would write NaN into dues_payments.year / member_add_ons.year
      // and break the add_ons year match. It won't become valid on retry — ack it.
      return { success: false, error: INVALID_PAYLOAD_ERROR };
    }
    const transaction = payload.data.transactions?.[0];
    const campaignId = payload.data.campaign_id == null ? null : String(payload.data.campaign_id);

    // --- Record the successful payment --------------------------------------
    // An unrecognized status won't become valid on retry — ack it (non-retryable) rather than
    // throwing into the generic catch and 500-looping Givebutter's retries.
    if (!(PAYMENT_STATUSES as readonly string[]).includes(payload.data.status)) {
      return { success: false, error: INVALID_PAYMENT_STATUS_ERROR };
    }

    // Filled inside the transaction, logged only once it commits (#2407 review).
    let revokedCredits: RevokedAddOnCredit[] = [];
    const result = await db.transaction(async (tx) => {
      // Serialize with any other delivery touching this transaction (PLA-1186).
      await lockGivebutterTransaction(tx, payload.data.id);

      // Resolve the payer by org-scoped email (profiles is tenant-scoped; emails collide
      // across orgs). Gmail dot-variants resolve to the same member (PLA-1186).
      const payerMatch = await matchByEmail(payload.data.email, profiles.email, (condition) =>
        tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(and(condition, eq(profiles.orgId, orgId))),
      );

      // Public (non-member) payer: persist the payment with user_id null and
      // skip dues/add-on side effects (PLA-1093). An ambiguous payer is recorded the
      // same way — unattributed beats attributed to the wrong member.
      const payerId = payerMatch.kind === "match" ? payerMatch.row.id : null;
      const unattributed: Pick<PaymentResult, "ambiguousPayer"> =
        payerMatch.kind === "ambiguous" ? { ambiguousPayer: true } : {};

      const paymentFields = {
        amount: String(payload.data.amount),
        paymentMethod: payload.data.payment_method,
        paymentStatus: payload.data.status,
        paymentDate: payload.data.created_at,
        rawWebhookData: payload.data,
      };

      // Find-or-create the payment by the GLOBALLY-unique transaction id (no org filter), then
      // validate ownership. A blind onConflictDoUpdate would (a) overwrite another org's row
      // (cross-tenant) and (b) resurrect a refunded payment back to succeeded — so insert
      // only-if-absent, re-read, validate org, and never re-process a refunded txn (PLA-823 review).
      const findPayment = () =>
        tx.query.payments.findFirst({
          where: (p, ops) => ops.eq(p.givebutterTransactionId, payload.data.id),
          columns: { id: true, orgId: true, givebutterCampaignId: true },
        });

      let payment = await findPayment();
      if (!payment) {
        const inserted = await tx
          .insert(payments)
          .values({
            orgId,
            givebutterTransactionId: payload.data.id,
            userId: payerId,
            ...(campaignId ? { givebutterCampaignId: campaignId } : {}),
            ...paymentFields,
          })
          .onConflictDoNothing({ target: payments.givebutterTransactionId })
          .returning({ id: payments.id, orgId: payments.orgId, givebutterCampaignId: payments.givebutterCampaignId });
        payment = inserted[0] ?? (await findPayment());
      }

      if (!payment) return { success: false, error: "Failed to find or create payment for transaction" };
      if (payment.orgId !== orgId) return { success: false, error: PAYMENT_ORG_MISMATCH_ERROR };
      // Attribute from the incoming campaign, else the one already stored on this org's payment:
      // the update below keeps a stored campaign when a replay omits it, so attribution must too,
      // or a replay would rewrite trusted event dues lines as annual.
      const campaignAttribution = await resolveGivebutterCampaignAttribution(
        tx,
        campaignId ?? payment.givebutterCampaignId,
        orgId,
      );
      const eventId = campaignAttribution.eventId;
      const duesYear = eventId || campaignAttribution.unresolved ? null : currentYear;
      await linkInboxRefundsToPayment(tx, orgId, String(payload.data.id), payment.id);

      // Read the status under the row lock the refund RPC also takes. An unlocked read could
      // miss a refund that commits before the update below, which would then write the payment
      // back to succeeded and replay its dues.
      const locked = await lockPaymentRow(tx, payment.id);
      if (!locked) return { success: false, error: "Failed to find or create payment for transaction" };

      // A success event for an already-refunded payment is an out-of-order replay — do NOT
      // resurrect the payment, its dues, or its add-on purchases (tier rules read these).
      if (locked.paymentStatus === "refunded") {
        return { success: true, userId: payerId, skipped: true as const, ...unattributed };
      }
      // A void or manual refund nets the original to zero and leaves it succeeded; crediting it
      // again would count the money twice. Its reversal locks this row first, so this cannot race.
      if (await findPaymentReversal(tx, orgId, locked)) {
        return { success: true, userId: payerId, skipped: "reversed" as const, ...unattributed };
      }

      // Refresh amount/status. Omit userId when the payer is unknown so a
      // public-payer replay cannot unlink a previously matched member.
      await tx
        .update(payments)
        .set({
          ...(payerId !== null ? { userId: payerId } : {}),
          ...(campaignId ? { givebutterCampaignId: campaignId } : {}),
          ...paymentFields,
        })
        .where(eq(payments.id, payment.id));

      const lineItems = transaction?.line_items ?? [];

      // Record/refresh dues line items for this payment. paidByUserId is set to the payer so a
      // later ticket.created that rewrites userId (payer→attendee) doesn't lose who actually paid.
      for (const item of lineItems) {
        const rawDuesType = determineDuesType(item.description);
        const { duesType, feeTierId } = campaignAttribution.unresolved
          ? { duesType: rawDuesType, feeTierId: null }
          : await resolveTierDues(tx, rawDuesType, currentYear, orgId, eventId);
        const existingDues = await tx
          .select({ id: duesPayments.id })
          .from(duesPayments)
          .where(
            and(
              eq(duesPayments.paymentId, payment.id),
              eq(duesPayments.description, item.description),
              eq(duesPayments.orgId, orgId),
            ),
          );

        if (existingDues.length > 0) {
          for (const record of existingDues) {
            await tx
              .update(duesPayments)
              .set({
                price: String(item.price),
                discount: String(item.discount),
                total: String(item.total),
                ...(payerId ? { paidByUserId: payerId } : {}),
                eventId,
                duesType,
                feeTierId,
                year: duesYear,
              })
              .where(eq(duesPayments.id, record.id));
          }
        } else {
          if (!payerId) continue;
          await tx.insert(duesPayments).values({
            orgId,
            paymentId: payment.id,
            userId: payerId,
            paidByUserId: payerId,
            eventId,
            description: item.description,
            itemType: item.subtype || item.type,
            price: String(item.price),
            discount: String(item.discount),
            total: String(item.total),
            quantity: item.quantity,
            category: categorizeLineItem(item.description),
            duesType,
            feeTierId: feeTierId ?? undefined,
            year: duesYear,
          });
        }
      }

      // A replay whose attribution changed or became unresolved moved the dues lines above; take
      // back this payment's add-on credits left in the old scope, so the credit below (or none,
      // when unresolved) is the only one it grants (playa-0i3qp.11.9).
      revokedCredits = await revokeRescopedAddOnCredits(tx, {
        orgId,
        transactionRef: String(payload.data.id),
        payerId,
        scope: campaignAttribution.unresolved ? null : eventId ? { eventId } : { eventId: null, year: currentYear },
      });

      if (campaignAttribution.unresolved) {
        await flagUnresolvedAttribution(tx, {
          orgId,
          paymentId: payment.id,
          campaignId: campaignId ?? payment.givebutterCampaignId ?? null,
        });
        return { success: true, userId: payerId, ...unattributed };
      }
      // A line recorded while the campaign was unresolved has no event and no year: a ticket that
      // arrived first, or a dues line an earlier unresolved delivery recorded. The loop above only
      // re-attributes lines named in this payload, so a settlement that omits one would leave it
      // unscoped forever. Attribute every still-unresolved line of the payment here.
      const unresolvedLines = await tx
        .select({ id: duesPayments.id, description: duesPayments.description })
        .from(duesPayments)
        .where(
          and(
            eq(duesPayments.paymentId, payment.id),
            eq(duesPayments.orgId, orgId),
            isNull(duesPayments.eventId),
            isNull(duesPayments.year),
          ),
        );
      for (const line of unresolvedLines) {
        const { duesType, feeTierId } = await resolveTierDues(
          tx,
          determineDuesType(line.description),
          currentYear,
          orgId,
          eventId,
        );
        await tx
          .update(duesPayments)
          .set({ eventId, duesType, feeTierId, year: duesYear })
          .where(and(eq(duesPayments.id, line.id), eq(duesPayments.orgId, orgId)));
      }
      // Every line now carries the payment's scope, so the marker an earlier delivery raised closes
      // (playa-0i3qp.11.69).
      await resolveUnresolvedAttribution(tx, orgId, payment.id);

      // A ticket that arrived before this transaction could not activate its attendee: the
      // payment was still pending and unattributed. Re-check every ticket-linked attendee now
      // that it is settled and attributed — even for a nonmember payer — so both delivery
      // orders converge (ticket-activation.ts).
      await activateTicketAttendees(tx, { orgId, eventId, year: currentYear }, payment.id);

      if (!payerId) {
        return { success: true, userId: payerId, ...unattributed };
      }

      // Add-on purchase verification: match line-item descriptions against add_ons configured
      // with purchase_method='givebutter' for this org + year, and credit member_add_ons.
      // Idempotent on (memberId, addOnId, year); setWhere stops a replayed success from
      // resurrecting an add-on a refund already marked refunded.
      const externalRefs = new Set(lineItems.map((item) => item.description));
      if (externalRefs.size > 0 && transaction) {
        let canCreditEventAddOns = true;
        if (eventId) {
          const [participation] = await tx
            .select({ profileId: eventParticipations.profileId })
            .from(eventParticipations)
            .where(
              and(
                eq(eventParticipations.orgId, orgId),
                eq(eventParticipations.eventId, eventId),
                eq(eventParticipations.profileId, payerId),
              ),
            )
            .limit(1);
          canCreditEventAddOns = Boolean(participation);
        }
        if (!canCreditEventAddOns) return { success: true, userId: payerId, ...unattributed };
        const purchasedAt = transaction.captured_at ?? payload.data.created_at;
        const candidates = await tx
          .select({ id: addOns.id, externalRef: addOns.externalRef })
          .from(addOns)
          .where(
            and(
              eq(addOns.orgId, orgId),
              definitionScope(addOns, { eventId, year: currentYear }),
              eq(addOns.purchaseMethod, "givebutter"),
              eq(addOns.isActive, true),
            ),
          );

        for (const addOn of candidates) {
          if (addOn.externalRef && externalRefs.has(addOn.externalRef)) {
            await tx
              .insert(memberAddOns)
              .values({
                orgId,
                memberId: payerId,
                addOnId: addOn.id,
                eventId,
                status: "purchased",
                purchasedAt,
                externalTransactionRef: payload.data.id,
                source: "webhook",
                year: eventId ? null : currentYear,
              })
              .onConflictDoUpdate({
                target: eventId
                  ? [memberAddOns.orgId, memberAddOns.eventId, memberAddOns.memberId, memberAddOns.addOnId]
                  : [memberAddOns.orgId, memberAddOns.memberId, memberAddOns.addOnId, memberAddOns.year],
                targetWhere: eventId ? isNotNull(memberAddOns.eventId) : isNull(memberAddOns.eventId),
                set: {
                  status: "purchased",
                  purchasedAt,
                  externalTransactionRef: payload.data.id,
                  refundedAt: null,
                  updatedAt: new Date().toISOString(),
                },
                setWhere: ne(memberAddOns.status, "refunded"),
              });
          }
        }
      }

      return { success: true, userId: payerId };
    });
    logRevokedAddOnCredits(revokedCredits);
    return result;
  } catch {
    // Never surface internal/DB error details to the caller.
    return { success: false, error: "Payment processing failed" };
  }
}
