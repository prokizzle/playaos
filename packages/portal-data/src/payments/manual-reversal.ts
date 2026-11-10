import type { Tx } from "@playa-os/db";
import { duesPayments, payments } from "@playa-os/db/schema";

import { parseRefundMetadata } from "../billing/refund-metadata";
import type { MemberRefundLedgerRow } from "./member-refund-ledger";
import type { RefundLedger } from "./refund-locks";
import { allocateReversal, type Reversible, toCents } from "./reversal-allocation";

type DuesType = MemberRefundLedgerRow["duesType"];

/** One dues type of the payment being reversed, with what earlier reversals left of it. */
export interface ReversibleDuesLine extends Reversible {
  duesType: DuesType;
  category: string | null;
}

const lineKey = (row: { duesType: DuesType; category: string | null }) =>
  `${row.duesType ?? ""}\u0000${row.category ?? ""}`;

function isReversalOf(row: MemberRefundLedgerRow, paymentId: string) {
  const metadata = parseRefundMetadata(row.rawWebhookData);
  return (
    toCents(row.total ?? 0) < 0 &&
    row.paymentStatus === "succeeded" &&
    metadata?.original_payment_id === paymentId &&
    (metadata.refund === true || metadata.void === true)
  );
}

/**
 * The dues types of `paymentId`'s lines for the member, each net of the reversal lines that name the
 * payment and match its type (playa-0i3qp.11.87).
 *
 * `remainingCents` is the refundable balance `buildRefundablePaymentOptions` computed from the same
 * rows. It can be lower than the lines' sum: a reversal written before .11.87 is one `base_dues` line
 * whatever the original's types, and a legacy refund without `original_payment_id` is spread by date.
 * Those cents come off the largest lines first, so the lines always sum to the balance and a
 * reversal never takes a type past what is left of it.
 */
export function reversibleDuesLines(
  rows: readonly MemberRefundLedgerRow[],
  paymentId: string,
  remainingCents: number,
): ReversibleDuesLine[] {
  const lines = new Map<string, ReversibleDuesLine>();
  for (const row of rows) {
    if (row.paymentId !== paymentId || toCents(row.total ?? 0) <= 0) continue;
    const key = lineKey(row);
    const line = lines.get(key) ?? { duesType: row.duesType, category: row.category, remainingCents: 0 };
    lines.set(key, { ...line, remainingCents: line.remainingCents + toCents(row.total ?? 0) });
  }
  for (const row of rows) {
    const line = isReversalOf(row, paymentId) ? lines.get(lineKey(row)) : undefined;
    if (line) lines.set(lineKey(row), { ...line, remainingCents: line.remainingCents + toCents(row.total ?? 0) });
  }

  const open = [...lines.values()].map((line) => ({ ...line, remainingCents: Math.max(0, line.remainingCents) }));
  let excess = open.reduce((sum, line) => sum + line.remainingCents, 0) - remainingCents;
  if (excess < 0) {
    throw new Error(`Payment ${paymentId} lines hold less than its ${remainingCents} refundable cents`);
  }
  const largestFirst = open.map((_, index) => index).sort((a, b) => open[b].remainingCents - open[a].remainingCents);
  for (const index of largestFirst) {
    if (excess === 0) break;
    const take = Math.min(open[index].remainingCents, excess);
    open[index] = { ...open[index], remainingCents: open[index].remainingCents - take };
    excess -= take;
  }
  return open;
}

export interface ManualReversalInput {
  orgId: string;
  memberId: string;
  /** The original payment's payer: the reversal payment is theirs, as the original was. */
  payerId: string;
  ledger: RefundLedger;
  amountCents: number;
  lines: readonly ReversibleDuesLine[];
  payment: { paymentMethod: "refund" | "void"; paymentDate: string; rawWebhookData: Record<string, unknown> };
  line: { itemType: "refund" | "void"; description: string };
}

const toAmount = (cents: number) => (cents / 100).toFixed(2);

/**
 * Write a manual refund or void (playa-0i3qp.11.87): one negative payment row for the payer, and one
 * negative dues line per dues type of the original, split by `allocateReversal`. The lines are the
 * member's, with `paid_by_user_id` set when someone else paid, as `recordManualPayment` wrote them.
 *
 * The caller holds the refund locks and has checked `amountCents` against the refundable balance.
 */
export async function insertManualReversal(tx: Pick<Tx, "insert">, input: ManualReversalInput): Promise<string> {
  const { orgId, memberId, payerId, ledger } = input;
  const shares = allocateReversal(input.lines, input.amountCents);

  const [reversal] = await tx
    .insert(payments)
    .values({
      userId: payerId,
      amount: toAmount(-input.amountCents),
      paymentMethod: input.payment.paymentMethod,
      paymentStatus: "succeeded",
      paymentDate: input.payment.paymentDate,
      rawWebhookData: input.payment.rawWebhookData,
      orgId,
    })
    .returning({ id: payments.id });
  if (!reversal) throw new Error(`Failed to record ${input.payment.paymentMethod}`);

  // The lines join the original's ledger: the event's lines, or the annual year.
  await tx.insert(duesPayments).values(
    shares.map(({ line, amountCents }) => ({
      paymentId: reversal.id,
      userId: memberId,
      paidByUserId: payerId !== memberId ? payerId : null,
      description: input.line.description,
      itemType: input.line.itemType,
      price: toAmount(-amountCents),
      discount: "0",
      total: toAmount(-amountCents),
      quantity: 1,
      category: line.category,
      duesType: line.duesType,
      eventId: ledger.eventId ?? null,
      year: ledger.eventId ? null : ledger.year,
      orgId,
    })),
  );
  return reversal.id;
}
