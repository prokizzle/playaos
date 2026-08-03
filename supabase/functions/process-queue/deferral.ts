/**
 * Deferral protocol for queue consumers.
 *
 * A consumer that can't run *yet* — because a prerequisite job hasn't finished —
 * is not failing. But pgmq increments `read_ct` on every delivery regardless of
 * cause, so signalling "come back later" by throwing a plain Error spends a
 * retry and dead-letters the message once the budget runs out. For `bm_sync`
 * that budget is 3 reads x 300s vt ~= 18 minutes, which a slow camp+art sync can
 * exceed — a silent pipeline stall needing manual re-enqueue.
 *
 * `DeferredError` marks that case. `process-queue` re-enqueues the message
 * instead of counting a retry. Re-enqueueing resets `read_ct`, so a genuine
 * failure *after* a deferral still gets its full retry budget — which setting a
 * new visibility timeout would not preserve.
 *
 * Deferrals are bounded by {@link MAX_DEFERRALS}, carried in the payload, so a
 * prerequisite that never lands dead-letters with a clear reason instead of
 * cycling forever.
 */

/** Payload key holding how many times this message has been deferred. */
export const DEFERRAL_COUNT_KEY = "_deferrals";

/**
 * Deferrals allowed before a message dead-letters. `process-bm_sync` runs every
 * minute, so 120 is roughly a two-hour wait for prerequisites — generous against
 * the ~18 minutes the retry budget alone allowed, and still bounded.
 */
export const MAX_DEFERRALS = 120;

/**
 * Thrown by a consumer whose prerequisites aren't met yet. Distinct from a
 * failure: `process-queue` re-enqueues rather than spending a retry.
 */
export class DeferredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeferredError";
  }
}

/** How many times this message has already been deferred (0 when never). */
export function readDeferralCount(message: Record<string, unknown>): number {
  const raw = message[DEFERRAL_COUNT_KEY];
  return typeof raw === "number" && Number.isInteger(raw) && raw > 0 ? raw : 0;
}

/** The payload to re-enqueue, with the deferral counter advanced. */
export function nextDeferralPayload(message: Record<string, unknown>): Record<string, unknown> {
  return { ...message, [DEFERRAL_COUNT_KEY]: readDeferralCount(message) + 1 };
}

/** True when this message has used its whole deferral budget. */
export function deferralsExhausted(message: Record<string, unknown>): boolean {
  return readDeferralCount(message) >= MAX_DEFERRALS;
}
