import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { payments, refundEvents } from "@playa-os/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

const providerId = z.union([z.string().min(1), z.number().int()]).transform(String);
const timestamp = z.preprocess(
  (value) =>
    typeof value === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
      ? `${value.replace(" ", "T")}Z`
      : value,
  z.string().datetime({ offset: true }),
);
export const RefundInboxPayloadSchema = z
  .object({
    event: z.literal("refund.created"),
    data: z
      .object({
        id: providerId,
        transaction_id: providerId,
        amount: z.number().nonnegative(),
        method: z.string().nullish(),
        reason: z.string().nullish(),
        status: z.string(),
        created_at: timestamp,
      })
      .passthrough(),
  })
  .passthrough();
/** Signature verification and tenant resolution must happen before calling this function. */
export async function storeVerifiedRefundEvent(orgId: string, payload: unknown) {
  const parsed = RefundInboxPayloadSchema.safeParse(payload);
  // Older provider payloads only carry transaction_id; the existing queue still handles those.
  if (!parsed.success) return { stored: false };
  const { data } = parsed.data;
  const payment = await dbAdmin.query.payments.findFirst({
    where: and(eq(payments.orgId, orgId), eq(payments.givebutterTransactionId, data.transaction_id)),
    columns: { id: true },
  });
  await dbAdmin
    .insert(refundEvents)
    .values({
      orgId,
      givebutterRefundId: data.id,
      givebutterTransactionId: data.transaction_id,
      amount: String(data.amount),
      method: data.method,
      reason: data.reason,
      status: data.status,
      refundedAt: data.created_at,
      paymentId: payment?.id ?? null,
      rawPayload: payload,
    })
    // A redelivery after the payment landed fills a still-empty link; an existing link is kept.
    .onConflictDoUpdate({
      target: [refundEvents.orgId, refundEvents.givebutterRefundId],
      set: { paymentId: sql`coalesce(${refundEvents.paymentId}, excluded.payment_id)` },
    });
  return { stored: true };
}

/**
 * A refund can reach the inbox before the payment it reverses exists, leaving payment_id null —
 * the refund worker defers until the payment lands, but the inbox row would otherwise stay
 * "unmatched" for good. Called wherever a Givebutter payment is first recorded for the org.
 */
export async function linkInboxRefundsToPayment(tx: Tx, orgId: string, transactionId: string, paymentId: string) {
  await tx
    .update(refundEvents)
    .set({ paymentId })
    .where(
      and(
        eq(refundEvents.orgId, orgId),
        eq(refundEvents.givebutterTransactionId, transactionId),
        isNull(refundEvents.paymentId),
      ),
    );
}
