/**
 * Crowded collect.payment.succeeded processor (PLA-679, Slice 5).
 *
 * In scope: recording the payment and crediting any matching add-on purchase to
 * member_add_ons (via add_ons.external_ref = the Crowded collectionId), mirroring
 * the add-on block of the Givebutter processor
 * (packages/portal-data/src/givebutter/processors/process-payment.ts). Idempotent
 * on payments.crowded_payment_id (unique constraint, PLA-679 migration) and on
 * (memberId, addOnId, year) for member_add_ons.
 *
 * OUT OF SCOPE: dues_payments recording (Crowded dues collection intents are
 * already recorded as "pending" payments by createIntentsForCollection —
 * reconciling that row on success is a separate, dues-specific concern) and
 * refund handling (collect.payment.refunded is not wired here).
 */

import type { dbAdmin as DbType } from "@playa-os/db/client";
import { addOns, memberAddOns, payments, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, isNull, ne } from "drizzle-orm";

import type { CrowdedPaymentEventData, CrowdedWebhookEventEnvelope } from "../types";

/** Returned when the contact has no matching synced profile in the org — won't resolve on retry, so acked. */
export const CONTACT_NOT_FOUND_ERROR = "Profile not found for Crowded contact";

/** Returned when the globally-unique payment id maps to a payment owned by another org. */
export const PAYMENT_ORG_MISMATCH_ERROR = "Payment belongs to a different org";

/** Returned when event.timestamp is malformed (→ NaN year) — won't resolve on retry, so acked. */
export const INVALID_PAYLOAD_ERROR = "Invalid webhook payload";

export interface CrowdedPaymentDeps {
  db: typeof DbType;
}

export interface CrowdedPaymentResult {
  success: boolean;
  userId?: string | null;
  error?: string;
}

/**
 * Process a verified collect.payment.succeeded event for `orgId`: record the payment
 * and, if its collectionId matches an add-on configured with purchase_method='crowded',
 * credit member_add_ons for the paying contact's profile.
 */
export async function processCrowdedPayment(
  deps: CrowdedPaymentDeps,
  event: CrowdedWebhookEventEnvelope<CrowdedPaymentEventData>,
  orgId: string,
): Promise<CrowdedPaymentResult> {
  const { db } = deps;
  const { data } = event;

  // A malformed timestamp would write NaN into member_add_ons.year (NOT NULL integer) and
  // break the add_ons year match. It won't become valid on retry — ack it (route.ts already
  // guards this too, but the processor validates independently — it may gain other callers).
  const currentYear = new Date(event.timestamp).getUTCFullYear();
  if (Number.isNaN(currentYear)) {
    return { success: false, error: INVALID_PAYLOAD_ERROR };
  }

  try {
    return await db.transaction(async (tx) => {
      // Resolve the payer by org-scoped Crowded contact id — syncMembersToContacts writes
      // profiles.crowded_contact_id. When the profile exists but sync has not finished yet,
      // this is transient; approval now awaits sync before emailing payment links, but other
      // entry points may still race — a reconcile job is the long-term backstop.
      const [payer] = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.crowdedContactId, data.contactId), eq(profiles.orgId, orgId)));

      if (!payer) return { success: false, error: CONTACT_NOT_FOUND_ERROR };

      // Find-or-create by the GLOBALLY-unique Crowded payment id (no org filter), then validate
      // ownership — mirrors the Givebutter processor's payments upsert exactly.
      const findPayment = () =>
        tx.query.payments.findFirst({
          where: (p, ops) => ops.eq(p.crowdedPaymentId, data.paymentId),
          columns: { id: true, orgId: true },
        });

      let payment = await findPayment();
      if (!payment) {
        const inserted = await tx
          .insert(payments)
          .values({
            orgId,
            userId: payer.id,
            crowdedIntentId: data.intentId,
            crowdedPaymentId: data.paymentId,
            amount: String(data.amount / 100),
            paymentMethod: data.method,
            paymentStatus: "succeeded",
            paymentDate: event.timestamp,
            rawWebhookData: data,
          })
          .onConflictDoNothing({ target: payments.crowdedPaymentId })
          .returning({ id: payments.id, orgId: payments.orgId });
        payment = inserted[0] ?? (await findPayment());
      }

      if (!payment) return { success: false, error: "Failed to find or create payment for Crowded payment" };
      if (payment.orgId !== orgId) return { success: false, error: PAYMENT_ORG_MISMATCH_ERROR };

      // Add-on purchase verification: unlike Givebutter's free-text line-item description match
      // (which needs N candidates fetched and compared), a Crowded event carries exactly one
      // collectionId, so the match goes straight into the WHERE clause. Idempotent on
      // (memberId, addOnId, year); setWhere stops a replayed success from resurrecting an add-on
      // a refund already marked refunded.
      const [addOn] = await tx
        .select({ id: addOns.id })
        .from(addOns)
        .where(
          and(
            eq(addOns.orgId, orgId),
            eq(addOns.year, currentYear),
            eq(addOns.purchaseMethod, "crowded"),
            eq(addOns.isActive, true),
            eq(addOns.externalRef, data.collectionId),
          ),
        );

      if (addOn) {
        await tx
          .insert(memberAddOns)
          .values({
            orgId,
            memberId: payer.id,
            addOnId: addOn.id,
            status: "purchased",
            purchasedAt: event.timestamp,
            externalTransactionRef: data.paymentId,
            source: "webhook",
            year: currentYear,
          })
          .onConflictDoUpdate({
            target: [memberAddOns.orgId, memberAddOns.memberId, memberAddOns.addOnId, memberAddOns.year],
            targetWhere: isNull(memberAddOns.eventId),
            set: {
              status: "purchased",
              purchasedAt: event.timestamp,
              externalTransactionRef: data.paymentId,
              refundedAt: null,
              updatedAt: new Date().toISOString(),
            },
            setWhere: ne(memberAddOns.status, "refunded"),
          });
      }

      return { success: true, userId: payer.id };
    });
  } catch (err) {
    // Log the real error internally (Sentry-tracked); never surface internal/DB details to the caller.
    logError(err, { action: "crowded:process-payment", extra: { eventId: event.eventId, orgId } });
    return { success: false, error: "Payment processing failed" };
  }
}
