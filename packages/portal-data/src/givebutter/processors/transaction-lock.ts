import type { dbAdmin as DbType } from "@playa-os/db/client";
import { payments } from "@playa-os/db/schema";
import { eq, sql } from "drizzle-orm";

type Tx = Parameters<Parameters<typeof DbType.transaction>[0]>[0];

/**
 * Serialize every webhook that touches one Givebutter transaction (PLA-1186).
 *
 * Givebutter retries on any non-2xx and can deliver the same event twice
 * concurrently; `ticket.created` and `transaction.succeeded` for one purchase also
 * land seconds apart. Both processors read-then-write — find the payment, look for an
 * existing dues line, insert if absent — and `dues_payments` has no unique key that
 * covers a transaction's line items (two identical tickets on one purchase are
 * legitimate rows), so two overlapping deliveries could both see "absent" and both
 * insert.
 *
 * A transaction-scoped advisory lock keyed on the Givebutter transaction id makes the
 * second delivery wait for the first to commit. Under READ COMMITTED its later
 * statements then see the committed rows and take the update path. The lock is
 * released at commit/rollback, so it is safe behind a transaction pooler, and each
 * processor takes exactly one, first, so they cannot deadlock against each other.
 * A `hashtext` collision between two transaction ids only serializes them needlessly.
 *
 * This lock does NOT cover refunds: `apply_givebutter_refund` never takes it. See
 * {@link lockPaymentRow} for that boundary.
 */
export async function lockGivebutterTransaction(tx: Tx, transactionId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`givebutter-transaction:${transactionId}`}))`);
}

/**
 * Lock the payment row and return its current status (PLA-1186 review on #1954).
 *
 * `apply_givebutter_refund` locks the same row `FOR UPDATE`. A status read without
 * that lock is a stale snapshot: a refund committing between it and a later write is
 * then overwritten (status back to succeeded) or missed (a dues line inserted
 * unrefunded). Holding the row lock orders the two: either the refund committed
 * first and this read returns `refunded`, or the refund waits for this transaction
 * to commit and then reverses everything it wrote.
 */
export async function lockPaymentRow(
  tx: Tx,
  paymentId: string,
): Promise<{ id: string; amount: string; rawWebhookData: unknown; paymentStatus: string | null } | undefined> {
  const [row] = await tx
    .select({
      id: payments.id,
      amount: payments.amount,
      rawWebhookData: payments.rawWebhookData,
      paymentStatus: payments.paymentStatus,
    })
    .from(payments)
    .where(eq(payments.id, paymentId))
    .for("update");
  return row;
}
