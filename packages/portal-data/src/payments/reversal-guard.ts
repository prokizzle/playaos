import type { Tx } from "@playa-os/db";
import { payments } from "@playa-os/db/schema";
import { ConflictError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, sql } from "drizzle-orm";

import { parseRefundMetadata } from "../billing/refund-metadata";

/** The refusals, worded for the write the caller is making. */
export interface ReversalGuardMessages {
  /** The payment is itself a void or manual refund entry. */
  reversalEntry: string;
  /** A void or manual refund already reversed this payment. */
  alreadyReversed: string;
}

/** How a payment is tied to a manual reversal: it is one, or one already reversed it. */
export type PaymentReversal = "reversal_entry" | "already_reversed";

/**
 * Find whether a payment is a void or manual refund entry, or was reversed by one
 * (playa-0i3qp.11.78). It returns rather than throws, for a caller that skips the write, such as a
 * payment processor (playa-0i3qp.11.69). Same lock requirement as {@link assertNotReversed}.
 */
export async function findPaymentReversal(
  tx: Pick<Tx, "select">,
  orgId: string,
  payment: { id: string; amount: string; rawWebhookData: unknown },
): Promise<PaymentReversal | null> {
  const metadata = parseRefundMetadata(payment.rawWebhookData);
  if (Number(payment.amount) < 0 || metadata?.refund || metadata?.void) return "reversal_entry";
  const [reversal] = await tx
    .select({ id: payments.id })
    .from(payments)
    .where(
      and(
        eq(payments.orgId, orgId),
        sql`${payments.rawWebhookData}->>'original_payment_id' = ${payment.id}`,
        sql`(${payments.rawWebhookData}->>'void' = 'true' OR ${payments.rawWebhookData}->>'refund' = 'true')`,
      ),
    )
    .limit(1);
  return reversal ? "already_reversed" : null;
}

/**
 * Refuse a write that would undo a manual reversal (playa-0i3qp.11.78). A void or manual refund is
 * append-only: a negative payment and dues line net the original to zero, and the original stays
 * `succeeded`. Marking either row refunded drops its dues lines from every view. On the reversal row
 * that resurrects the money it reversed; on the original it reverses the money twice.
 *
 * The caller must hold the payment's row lock (FOR UPDATE or FOR NO KEY UPDATE). A void or manual
 * refund locks the member's ledger payment rows, the original included, FOR UPDATE before it inserts
 * its reversal, so the check cannot race one.
 */
export async function assertNotReversed(
  tx: Pick<Tx, "select">,
  orgId: string,
  payment: { id: string; amount: string; rawWebhookData: unknown },
  messages: ReversalGuardMessages,
): Promise<void> {
  const reversal = await findPaymentReversal(tx, orgId, payment);
  if (reversal === "reversal_entry") throw new ConflictError(messages.reversalEntry);
  if (reversal === "already_reversed") throw new ConflictError(messages.alreadyReversed);
}
