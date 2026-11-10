/**
 * The unattributed payments queue (playa-0i3qp.11.69): open payment attribution markers an admin
 * works at /admin/payments/unattributed. See attribution-markers.ts for the markers and how the
 * processors open and close them.
 *
 *   list     open markers with their payment, newest first
 *   dismiss  close one as 'dismissed', with the admin and a note
 *   rerun    run the payment's processor again on its stored webhook data, after the admin fixed
 *            the mapping; the processor closes the marker itself when it now attributes the payment
 *
 * A per-payment override (attribute this one payment by hand) is tracked in playa-0i3qp.11.85.
 */

import type { dbAdmin as DbType } from "@playa-os/db/client";
import { transactionReconciliationSkipped as markers, payments, profiles } from "@playa-os/db/schema";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";

import { isCrowdedPaymentSucceededEvent } from "../crowded/processors/payment-event";
import { processCrowdedPayment } from "../crowded/processors/process-payment";
import type { CrowdedWebhookEventEnvelope } from "../crowded/types";
import { isGivebutterPaymentPayload } from "../givebutter/processors/payment-payload";
import { processGivebutterPayment } from "../givebutter/processors/process-payment";
import { PAYMENT_MARKER_PREFIXES, type PaymentMarkerPrefix, paymentMarkerKey } from "./attribution-markers";

type Db = typeof DbType;

/** Open markers listed per page; the queue is a work list, not a report. */
export const UNATTRIBUTED_QUEUE_LIMIT = 200;
export const DISMISS_NOTE_MAX_LENGTH = 500;

export interface UnattributedPayment {
  markerKey: string;
  prefix: PaymentMarkerPrefix;
  reason: string;
  firstSeenAt: string;
  lastSeenAt: string;
  paymentId: string;
  amount: string;
  paymentDate: string | null;
  paymentStatus: string | null;
  /**
   * Who paid, from the provider's own identity: the Givebutter donor's name and email, or the
   * Crowded contact's profile. Not `payments.user_id`, which can be a ticket attendee or a
   * checkout's debtor rather than the payer.
   */
  payerName: string | null;
  payerEmail: string | null;
  /** The member the payment is recorded against (`payments.user_id`), when it has one. */
  memberName: string | null;
  memberEmail: string | null;
}

/** "<prefix>:<payment uuid>": compared as text, so a malformed key never fails a uuid cast. */
const markerPrefix = sql`split_part(${markers.markerKey}, ':', 1)`;
const markerPaymentId = sql`split_part(${markers.markerKey}, ':', 2)`;

/**
 * The org's one profile whose Crowded contact id is the payment's; null when none or several match,
 * so an ambiguous contact never names a guess.
 */
const crowdedContactPayer = sql<{ firstName: string | null; lastName: string | null; email: string | null } | null>`(
  SELECT json_build_object(
    'firstName', max(cp.first_name), 'lastName', max(cp.last_name), 'email', max(cp.email::text)
  )
  FROM public.profiles cp
  WHERE cp.org_id = ${payments.orgId} AND cp.crowded_contact_id = ${payments.rawWebhookData} ->> 'contactId'
  HAVING count(*) = 1
)`;

function fullName(first: string | null | undefined, last: string | null | undefined): string | null {
  return [first, last].filter(Boolean).join(" ") || null;
}

interface PayerSource {
  rawFirstName: string | null;
  rawLastName: string | null;
  rawEmail: string | null;
  contactPayer: { firstName: string | null; lastName: string | null; email: string | null } | null;
}

/** The payer as the provider identified them (see {@link UnattributedPayment.payerName}). */
function payerOf(
  prefix: PaymentMarkerPrefix,
  row: PayerSource,
): { payerName: string | null; payerEmail: string | null } {
  if (prefix === "crowded-attribution") {
    const contact = row.contactPayer;
    return { payerName: fullName(contact?.firstName, contact?.lastName), payerEmail: contact?.email ?? null };
  }
  return { payerName: fullName(row.rawFirstName, row.rawLastName), payerEmail: row.rawEmail };
}

function prefixOf(markerKey: string): PaymentMarkerPrefix | null {
  const prefix = markerKey.slice(0, markerKey.indexOf(":"));
  return (PAYMENT_MARKER_PREFIXES as readonly string[]).includes(prefix) ? (prefix as PaymentMarkerPrefix) : null;
}

/** Open payment markers for `orgId`, each with the payment it names. */
export async function listUnattributedPayments(db: Db, orgId: string): Promise<UnattributedPayment[]> {
  const rows = await db
    .select({
      markerKey: markers.markerKey,
      reason: markers.reason,
      firstSeenAt: markers.firstSeenAt,
      lastSeenAt: markers.lastSeenAt,
      paymentId: payments.id,
      amount: payments.amount,
      paymentDate: payments.paymentDate,
      paymentStatus: payments.paymentStatus,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      email: profiles.email,
      rawFirstName: sql<string | null>`${payments.rawWebhookData} ->> 'first_name'`,
      rawLastName: sql<string | null>`${payments.rawWebhookData} ->> 'last_name'`,
      rawEmail: sql<string | null>`${payments.rawWebhookData} ->> 'email'`,
      contactPayer: crowdedContactPayer,
    })
    .from(markers)
    .innerJoin(payments, and(eq(payments.orgId, markers.orgId), sql`${payments.id}::text = ${markerPaymentId}`))
    .leftJoin(profiles, and(eq(profiles.id, payments.userId), eq(profiles.orgId, payments.orgId)))
    .where(
      and(eq(markers.orgId, orgId), isNull(markers.resolvedAt), inArray(markerPrefix, [...PAYMENT_MARKER_PREFIXES])),
    )
    .orderBy(desc(markers.lastSeenAt))
    .limit(UNATTRIBUTED_QUEUE_LIMIT);

  return rows.flatMap((row) => {
    const prefix = prefixOf(row.markerKey);
    if (!prefix) return [];
    return [
      {
        markerKey: row.markerKey,
        prefix,
        reason: row.reason,
        firstSeenAt: row.firstSeenAt,
        lastSeenAt: row.lastSeenAt,
        paymentId: row.paymentId,
        amount: row.amount,
        paymentDate: row.paymentDate,
        paymentStatus: row.paymentStatus,
        ...payerOf(prefix, row),
        memberName: fullName(row.firstName, row.lastName),
        memberEmail: row.email ?? null,
      },
    ];
  });
}

export interface DismissInput {
  orgId: string;
  markerKey: string;
  profileId: string;
  note: string | null;
}

/** Close an open marker as dismissed. False when it is missing or already closed. */
export async function dismissUnattributedPayment(db: Db, input: DismissInput): Promise<boolean> {
  if (!prefixOf(input.markerKey)) return false;
  const closed = await db
    .update(markers)
    .set({
      resolvedAt: sql`now()`,
      resolution: "dismissed",
      resolvedReason: sql`${markers.reason}`,
      resolvedByProfileId: input.profileId,
      resolutionNote: input.note,
    })
    .where(and(eq(markers.orgId, input.orgId), eq(markers.markerKey, input.markerKey), isNull(markers.resolvedAt)))
    .returning({ markerKey: markers.markerKey });
  return closed.length > 0;
}

export type RerunOutcome =
  | { kind: "attributed" }
  /** An admin dismissed the marker while the re-run ran; the processor did not close it. */
  | { kind: "dismissed" }
  | { kind: "still_unattributed"; reason: string }
  | { kind: "refused"; reason: RerunRefusal }
  | { kind: "failed"; error: string };

export type RerunRefusal =
  | "not_found"
  | "closed"
  | "refunded"
  | "reversed"
  | "missing_webhook_data"
  | "invalid_webhook_data";

interface StoredPayment {
  id: string;
  paymentStatus: string | null;
  paymentDate: string | null;
  refundedAt: string | null;
  rawWebhookData: unknown;
}

async function loadMarkerPayment(db: Db, orgId: string, markerKey: string) {
  const prefix = prefixOf(markerKey);
  if (!prefix) return null;
  const paymentId = markerKey.slice(prefix.length + 1);
  const [marker] = await db
    .select({ resolvedAt: markers.resolvedAt })
    .from(markers)
    .where(and(eq(markers.orgId, orgId), eq(markers.markerKey, markerKey)));
  if (!marker) return null;
  const [payment] = await db
    .select({
      id: payments.id,
      paymentStatus: payments.paymentStatus,
      paymentDate: payments.paymentDate,
      refundedAt: payments.refundedAt,
      rawWebhookData: payments.rawWebhookData,
    })
    .from(payments)
    .where(and(eq(payments.orgId, orgId), sql`${payments.id}::text = ${paymentId}`));
  if (!payment) return null;
  return { prefix, marker, payment: payment as StoredPayment };
}

/** The processor call for a stored payment, or why it cannot be made. */
function rerunFor(
  db: Db,
  orgId: string,
  prefix: PaymentMarkerPrefix,
  payment: StoredPayment,
): (() => Promise<{ success: boolean; error?: string; skipped?: unknown }>) | RerunRefusal {
  if (payment.rawWebhookData == null) return "missing_webhook_data";
  if (prefix === "crowded-attribution") {
    // The stored data is the event's `data`; its timestamp was written as the payment date.
    const envelope: CrowdedWebhookEventEnvelope = {
      eventId: `rerun:${payment.id}`,
      eventType: "collect.payment.succeeded",
      version: "1.0",
      timestamp: payment.paymentDate ?? "",
      context: { partnerId: "", organizationId: "", chapterId: "" },
      data: payment.rawWebhookData,
    };
    if (!isCrowdedPaymentSucceededEvent(envelope)) return "invalid_webhook_data";
    return () => processCrowdedPayment({ db }, envelope, orgId);
  }
  const payload = { event: "transaction.succeeded", data: payment.rawWebhookData };
  if (!isGivebutterPaymentPayload(payload)) return "invalid_webhook_data";
  return () => processGivebutterPayment({ db }, payload, orgId);
}

/**
 * Run the marker's processor again on the payment's stored webhook data. The processor opens its
 * own transaction and is idempotent on the payment, so a re-run only re-attributes it.
 */
export async function rerunUnattributedPayment(db: Db, orgId: string, markerKey: string): Promise<RerunOutcome> {
  const loaded = await loadMarkerPayment(db, orgId, markerKey);
  if (!loaded) return { kind: "refused", reason: "not_found" };
  const { prefix, marker, payment } = loaded;
  if (marker.resolvedAt) return { kind: "refused", reason: "closed" };
  // A refund reverses the payment; re-recording it would undo the refund.
  if (payment.refundedAt || payment.paymentStatus === "refunded") return { kind: "refused", reason: "refunded" };

  const run = rerunFor(db, orgId, prefix, payment);
  if (typeof run === "string") return { kind: "refused", reason: run };
  const result = await run();
  if (!result.success) return { kind: "failed", error: result.error ?? "Processing failed" };
  // Both processors re-read the refund status under the payment's row lock, inside their own
  // transaction, and write nothing for a payment refunded after the check above.
  // A void or manual refund (playa-0i3qp.11.78) leaves the original succeeded, so only the
  // processor's reversal check under that lock catches it.
  if (result.skipped === "reversed") return { kind: "refused", reason: "reversed" };
  if (result.skipped) return { kind: "refused", reason: "refunded" };

  const [after] = await db
    .select({ resolvedAt: markers.resolvedAt, resolution: markers.resolution, reason: markers.reason })
    .from(markers)
    .where(and(eq(markers.orgId, orgId), eq(markers.markerKey, paymentMarkerKey(prefix, payment.id))));
  if (!after) return { kind: "refused", reason: "not_found" };
  if (!after.resolvedAt) return { kind: "still_unattributed", reason: after.reason };
  // A concurrent dismiss also closes the marker: report what closed it, never a false attribution.
  return after.resolution === "auto_resolved" ? { kind: "attributed" } : { kind: "dismissed" };
}
