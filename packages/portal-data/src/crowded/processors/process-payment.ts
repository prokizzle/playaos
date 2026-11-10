/**
 * Crowded collect.payment.succeeded processor (PLA-679, Slice 5).
 *
 * In scope: recording the payment and crediting any matching add-on purchase to
 * member_add_ons (via add_ons.external_ref = the Crowded collectionId), mirroring
 * the add-on block of the Givebutter processor
 * (packages/portal-data/src/givebutter/processors/process-payment.ts). Idempotent
 * on payments.crowded_payment_id and crowded_intent_id (unique keys) and on
 * member_add_ons' event key (org, event, member, add-on) or annual key
 * (org, member, add-on, year).
 *
 * Attribution (ADR-132, playa-0i3qp.11.4.6): the purchase belongs to the event or camp year of
 * the add-on its collection is configured on, never the year of the webhook's timestamp. A
 * collection no single active Crowded add-on claims, or an event add-on bought by a member who
 * does not take part in the event, records the payment and credits nothing.
 *
 * A dues collection's intent is already a "pending" payment from createIntentsForCollection; the
 * success completes that row in place (record-crowded-payment.ts, playa-0i3qp.11.68), one payment
 * per intent (payments_crowded_intent_id_key).
 *
 * OUT OF SCOPE: dues_payments recording and refund handling (collect.payment.refunded is not
 * wired here).
 */

import type { dbAdmin as DbType } from "@playa-os/db/client";
import { addOns, duesCollections, eventParticipations, memberAddOns, payments, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";

import { flagPaymentMarker, paymentMarkerKey, resolvePaymentMarker } from "../../payments/attribution-markers";
import { findPaymentReversal } from "../../payments/reversal-guard";
import type { CrowdedPaymentEventData, CrowdedWebhookEventEnvelope } from "../types";
import { INTENT_ALREADY_PAID_ERROR, recordCrowdedPayment } from "./record-crowded-payment";

export { INTENT_ALREADY_PAID_ERROR } from "./record-crowded-payment";

/** Returned when the contact has no matching synced profile in the org — won't resolve on retry, so acked. */
export const CONTACT_NOT_FOUND_ERROR = "Profile not found for Crowded contact";

/** Returned when the globally-unique payment id maps to a payment owned by another org. */
export const PAYMENT_ORG_MISMATCH_ERROR = "Payment belongs to a different org";

/** Returned when event.timestamp is malformed — won't resolve on retry, so acked. */
export const INVALID_PAYLOAD_ERROR = "Invalid webhook payload";

export interface CrowdedPaymentDeps {
  db: typeof DbType;
}

export interface CrowdedPaymentResult {
  success: boolean;
  userId?: string | null;
  error?: string;
  /** Why a recorded payment credited nothing: its collection is unmapped or unusable. */
  unattributed?: CrowdedUnattributedReason;
  /** Set when the payment was refunded before this delivery could credit it; nothing was written. */
  skipped?: "refunded" | "reversed";
}

export type CrowdedUnattributedReason =
  | "unmapped_collection"
  | "ambiguous_collection"
  | "not_event_participant"
  | "ledgerless_add_on";

type Tx = Parameters<Parameters<typeof DbType.transaction>[0]>[0];

/**
 * A recorded Crowded payment that credited nothing (playa-0i3qp.11.4.6). Idempotent per payment:
 * a redelivery only bumps last_seen_at, the marker the Givebutter attribution flag also writes.
 * The structured warn line is the alert; rejecting the webhook would only make Crowded retry.
 */
async function flagCrowdedUnattributed(
  tx: Tx,
  input: { orgId: string; paymentId: string; collectionId: string; reason: CrowdedUnattributedReason },
): Promise<void> {
  await flagPaymentMarker(tx, {
    orgId: input.orgId,
    markerKey: paymentMarkerKey("crowded-attribution", input.paymentId),
    reason: input.reason,
  });
  // biome-ignore lint/suspicious/noConsole: structured Vercel log line
  console.warn(JSON.stringify({ event: "crowded_unattributed", ...input }));
}

/** Add-ons that claim a Crowded collection; 2 rows are enough to see an ambiguous mapping. */
const ADD_ON_MATCH_LIMIT = 2;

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

  // A malformed timestamp would be written as the payment and purchase time. It won't become
  // valid on retry — ack it (route.ts already guards this too, but the processor validates
  // independently — it may gain other callers). The timestamp never picks the camp year.
  if (Number.isNaN(new Date(event.timestamp).getTime())) {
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

      // Completes the checkout's pending intent row, or reuses / creates the payment (playa-0i3qp.11.68),
      // then validates ownership: both Crowded ids are global, so the row may belong to another org.
      const recorded = await recordCrowdedPayment(tx, { orgId, payerId: payer.id, event });
      if (recorded.kind === "missing") {
        return { success: false, error: "Failed to find or create payment for Crowded payment" };
      }
      const { payment } = recorded;
      if (payment.orgId !== orgId) return { success: false, error: PAYMENT_ORG_MISMATCH_ERROR };
      if (recorded.kind === "intent_already_paid") {
        // biome-ignore lint/suspicious/noConsole: structured Vercel log line
        console.warn(
          JSON.stringify({
            event: "crowded_intent_already_paid",
            orgId,
            paymentId: payment.id,
            crowdedPaymentId: data.paymentId,
          }),
        );
        return { success: false, error: INTENT_ALREADY_PAID_ERROR };
      }

      // Re-read the refund status under the row lock the refund action also takes
      // (payments/admin.ts). A replay or an admin re-run (playa-0i3qp.11.69) reuses the payment
      // without a lock, so a refund committing after its unlocked checks would otherwise be
      // re-credited. Payment before the add-on write's profile key share is the refund's
      // ledger-then-profile order (playa-0i3qp.11.78).
      const [locked] = await tx
        .select({
          id: payments.id,
          amount: payments.amount,
          rawWebhookData: payments.rawWebhookData,
          paymentStatus: payments.paymentStatus,
          refundedAt: payments.refundedAt,
        })
        .from(payments)
        .where(and(eq(payments.id, payment.id), eq(payments.orgId, orgId)))
        .limit(1)
        .for("update");
      if (!locked) return { success: false, error: "Failed to find or create payment for Crowded payment" };
      if (locked.paymentStatus === "refunded" || locked.refundedAt) {
        return { success: true, userId: payer.id, skipped: "refunded" };
      }
      // A void or manual refund nets the original to zero and leaves it succeeded; crediting it
      // again would count the money twice. Its reversal locks this row first, so this cannot race.
      if (await findPaymentReversal(tx, orgId, locked)) {
        return { success: true, userId: payer.id, skipped: "reversed" };
      }

      // Add-on purchase verification: a Crowded event carries exactly one collectionId, so the
      // match goes straight into the WHERE clause. No year filter: the add-on's own event or camp
      // year attributes the purchase (playa-0i3qp.11.4.6). Two active add-ons on one collection
      // cannot be told apart, so neither is credited.
      const matches = await tx
        .select({ id: addOns.id, eventId: addOns.eventId, year: addOns.year })
        .from(addOns)
        .where(
          and(
            eq(addOns.orgId, orgId),
            eq(addOns.purchaseMethod, "crowded"),
            eq(addOns.isActive, true),
            eq(addOns.externalRef, data.collectionId),
          ),
        )
        .limit(ADD_ON_MATCH_LIMIT);

      const unattributed = async (reason: CrowdedUnattributedReason): Promise<CrowdedPaymentResult> => {
        await flagCrowdedUnattributed(tx, { orgId, paymentId: payment.id, collectionId: data.collectionId, reason });
        return { success: true, userId: payer.id, unattributed: reason };
      };
      // The collection claims the payment now: close the marker an earlier delivery raised.
      const attributed = async (): Promise<CrowdedPaymentResult> => {
        await resolvePaymentMarker(tx, orgId, paymentMarkerKey("crowded-attribution", payment.id));
        return { success: true, userId: payer.id };
      };

      if (matches.length > 1) return unattributed("ambiguous_collection");
      const [addOn] = matches;
      if (!addOn) {
        // A dues collection's payment is reconciled on the dues side (playa-0i3qp.11.68); any
        // other collection is one nothing here claims.
        const [dues] = await tx
          .select({ id: duesCollections.id })
          .from(duesCollections)
          .where(and(eq(duesCollections.orgId, orgId), eq(duesCollections.crowdedCollectionId, data.collectionId)))
          .limit(1);
        if (!dues) return unattributed("unmapped_collection");
        // Only a checkout intent row is born linked. A payment recorded with no checkout row, or
        // before the collection was mapped, links here, so the marker never closes on an unlinked
        // payment. A row already linked keeps its collection: the intent decides who owes.
        await tx
          .update(payments)
          .set({ duesCollectionId: dues.id })
          .where(and(eq(payments.id, payment.id), eq(payments.orgId, orgId), isNull(payments.duesCollectionId)));
        return attributed();
      }

      const { eventId, year } = addOn;
      // A reusable add-on definition (no event, no year) names no ledger to credit, and
      // member_add_ons requires one of the two; never fall back to a current year.
      if (!eventId && year == null) return unattributed("ledgerless_add_on");
      if (eventId) {
        // member_add_ons' event rows reference the member's participation (FK), as on Givebutter.
        const [participation] = await tx
          .select({ profileId: eventParticipations.profileId })
          .from(eventParticipations)
          .where(
            and(
              eq(eventParticipations.orgId, orgId),
              eq(eventParticipations.eventId, eventId),
              eq(eventParticipations.profileId, payer.id),
            ),
          )
          .limit(1);
        if (!participation) return unattributed("not_event_participant");
      }

      // Idempotent on the event or annual key; setWhere stops a replayed success from resurrecting
      // an add-on a refund already marked refunded.
      await tx
        .insert(memberAddOns)
        .values({
          orgId,
          memberId: payer.id,
          addOnId: addOn.id,
          eventId,
          status: "purchased",
          purchasedAt: event.timestamp,
          externalTransactionRef: data.paymentId,
          source: "webhook",
          year: eventId ? null : year,
        })
        .onConflictDoUpdate({
          target: eventId
            ? [memberAddOns.orgId, memberAddOns.eventId, memberAddOns.memberId, memberAddOns.addOnId]
            : [memberAddOns.orgId, memberAddOns.memberId, memberAddOns.addOnId, memberAddOns.year],
          targetWhere: eventId ? isNotNull(memberAddOns.eventId) : isNull(memberAddOns.eventId),
          set: {
            status: "purchased",
            purchasedAt: event.timestamp,
            externalTransactionRef: data.paymentId,
            refundedAt: null,
            updatedAt: new Date().toISOString(),
          },
          setWhere: ne(memberAddOns.status, "refunded"),
        });

      return attributed();
    });
  } catch (err) {
    // Log the real error internally (Sentry-tracked); never surface internal/DB details to the caller.
    logError(err, { action: "crowded:process-payment", extra: { eventId: event.eventId, orgId } });
    return { success: false, error: "Payment processing failed" };
  }
}
