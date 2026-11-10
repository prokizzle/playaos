/**
 * The payments row for a Crowded collect.payment.succeeded event (playa-0i3qp.11.68).
 *
 * Checkout (createIntentsForCollection) already inserted a pending row keyed by the intent id. A
 * success completes that row in place, so one intent is one payment:
 *
 *   1. found by the globally-unique Crowded payment id: a redelivery, reused as is;
 *   2. else the intent's row, locked FOR UPDATE, completed with the payment;
 *   3. else (no checkout row, e.g. an add-on collection) a new succeeded row.
 *
 * The intent decides who owes: a completed row keeps its user_id and dues_collection_id even when
 * the paying contact resolves to another profile, which only logs crowded_intent_payer_mismatch.
 * The caller validates the row's org.
 */

import type { Tx } from "@playa-os/db";
import { payments } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";

import type { CrowdedPaymentEventData, CrowdedWebhookEventEnvelope } from "../types";

/** Returned when an intent already carries a different Crowded payment; retrying won't change it. */
export const INTENT_ALREADY_PAID_ERROR = "Crowded intent already completed by another payment";

export interface RecordedCrowdedPayment {
  id: string;
  orgId: string;
}

export type RecordCrowdedPaymentResult =
  | { kind: "recorded"; payment: RecordedCrowdedPayment }
  | { kind: "missing" }
  | { kind: "intent_already_paid"; payment: RecordedCrowdedPayment };

type PaymentTx = Pick<Tx, "query" | "select" | "insert" | "update">;

interface RecordInput {
  orgId: string;
  payerId: string;
  event: CrowdedWebhookEventEnvelope<CrowdedPaymentEventData>;
}

const REF = { id: payments.id, orgId: payments.orgId };

function findByPaymentId(tx: PaymentTx, paymentId: string) {
  return tx.query.payments.findFirst({
    where: (p, ops) => ops.eq(p.crowdedPaymentId, paymentId),
    columns: { id: true, orgId: true },
  });
}

/** Succeeded-payment fields, shared by completing a checkout row and inserting a new one. */
function settledFields(event: RecordInput["event"]) {
  const { data } = event;
  return {
    crowdedPaymentId: data.paymentId,
    amount: String(data.amount / 100),
    paymentMethod: data.method,
    paymentStatus: "succeeded",
    paymentDate: event.timestamp,
    rawWebhookData: data,
  };
}

async function completeIntentRow(tx: PaymentTx, input: RecordInput): Promise<RecordCrowdedPaymentResult | undefined> {
  const { data } = input.event;
  // No org filter, like the payment-id lookup: intent ids are global, and the caller rejects a
  // row owned by another org.
  const [intent] = await tx
    .select({ ...REF, userId: payments.userId, crowdedPaymentId: payments.crowdedPaymentId })
    .from(payments)
    .where(eq(payments.crowdedIntentId, data.intentId))
    .limit(1)
    .for("update");
  if (!intent) return undefined;

  const ref = { id: intent.id, orgId: intent.orgId };
  if (intent.orgId !== input.orgId) return { kind: "recorded", payment: ref };
  // A concurrent delivery of this payment completed the row while we waited on the lock.
  if (intent.crowdedPaymentId === data.paymentId) return { kind: "recorded", payment: ref };
  if (intent.crowdedPaymentId) return { kind: "intent_already_paid", payment: ref };

  if (intent.userId !== input.payerId) {
    // biome-ignore lint/suspicious/noConsole: structured Vercel log line
    console.warn(
      JSON.stringify({
        event: "crowded_intent_payer_mismatch",
        orgId: input.orgId,
        paymentId: intent.id,
        intentUserId: intent.userId,
        payerId: input.payerId,
      }),
    );
  }

  await tx.update(payments).set(settledFields(input.event)).where(eq(payments.id, intent.id));
  return { kind: "recorded", payment: ref };
}

async function insertPayment(tx: PaymentTx, input: RecordInput): Promise<RecordCrowdedPaymentResult> {
  const { data } = input.event;
  // No conflict target: a concurrent delivery may hit either crowded_payment_id or
  // crowded_intent_id first, and both keys mean the same payment already exists.
  const inserted = await tx
    .insert(payments)
    .values({
      orgId: input.orgId,
      userId: input.payerId,
      crowdedIntentId: data.intentId,
      ...settledFields(input.event),
    })
    .onConflictDoNothing()
    .returning(REF);
  const payment = inserted[0] ?? (await findByPaymentId(tx, data.paymentId));
  if (payment) return { kind: "recorded", payment };
  // The conflict was on the intent: a row for it committed meanwhile, so settle against that row.
  return (await completeIntentRow(tx, input)) ?? { kind: "missing" };
}

export async function recordCrowdedPayment(tx: PaymentTx, input: RecordInput): Promise<RecordCrowdedPaymentResult> {
  const replay = await findByPaymentId(tx, input.event.data.paymentId);
  if (replay) return { kind: "recorded", payment: replay };
  return (await completeIntentRow(tx, input)) ?? insertPayment(tx, input);
}
