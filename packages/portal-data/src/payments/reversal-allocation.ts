/**
 * Splitting a manual reversal across the dues types of the payment it reverses (playa-0i3qp.11.87).
 *
 * A payment can carry several dues lines, such as base dues plus an RV fee. A refund or void line
 * written as one `base_dues` line moves money between types: the base balance drops by the RV
 * share and the RV balance keeps it. So each reversal line takes one of the original's types,
 * and the amount is split across them by what each still has net of earlier reversals.
 *
 * Amounts are integer cents, so the split is exact.
 */

/** A line of the original payment, with what is left of it after earlier reversals. */
export interface Reversible {
  /** The line's original total minus its earlier reversals, in cents. Zero or less is skipped. */
  remainingCents: number;
}

/** The part of the reversal one line takes. */
export interface ReversalShare<T extends Reversible> {
  line: T;
  amountCents: number;
}

/** Dollars from a numeric(10,2) column to integer cents. */
export function toCents(amount: string | number): number {
  return Math.round(Number(amount) * 100);
}

/**
 * The reversal of `amountCents`, split across `lines`.
 *
 * - The full remaining amount reverses each line's remaining.
 * - A partial amount is split pro-rata by remaining, each share rounded down. The leftover cents go
 *   to the largest line first, then the next, never past a line's remaining.
 *
 * Lines with nothing remaining get no share. The result keeps `lines`' order. Throws when
 * `amountCents` is not a positive integer or exceeds the total remaining: the caller checks the
 * refundable balance first, so either is a bug.
 */
export function allocateReversal<T extends Reversible>(lines: readonly T[], amountCents: number): ReversalShare<T>[] {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new Error(`Reversal amount must be a positive whole number of cents, got ${amountCents}`);
  }
  const open = lines.filter((line) => line.remainingCents > 0);
  const total = open.reduce((sum, line) => sum + line.remainingCents, 0);
  if (amountCents > total) {
    throw new Error(`Reversal of ${amountCents} cents exceeds the ${total} cents remaining`);
  }

  const shares = open.map((line) => Math.floor((amountCents * line.remainingCents) / total));
  let leftover = amountCents - shares.reduce((sum, share) => sum + share, 0);
  const largestFirst = open.map((_, index) => index).sort((a, b) => open[b].remainingCents - open[a].remainingCents);
  for (const index of largestFirst) {
    if (leftover === 0) break;
    const room = open[index].remainingCents - shares[index];
    const add = Math.min(room, leftover);
    shares[index] += add;
    leftover -= add;
  }

  return open.map((line, index) => ({ line, amountCents: shares[index] })).filter((share) => share.amountCents > 0);
}
