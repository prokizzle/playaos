/**
 * Retry helper for the Supavisor pooler's transient `ECHECKOUTTIMEOUT` —
 * "unable to check out connection from the pool ... in Transaction mode".
 * Seen on `/mcp` under connection bursts (Sentry PLAYA-OS-15): the pooler
 * itself (not our local `postgres.js` pool, capped at `max: 3` per
 * PLA-1037) rejects a query when every backend connection is checked out.
 * It clears within milliseconds once another caller's transaction ends, so a
 * short bounded retry turns a hard failure into a slower success instead of
 * an unhandled rejection.
 *
 * The code is matched across the WHOLE cause chain, because callers go through
 * Drizzle: a failed query surfaces as a `DrizzleQueryError`
 * (`Failed query: <sql>`) with the driver's `PostgresError` hung off `cause`,
 * so neither `code` nor the message on the top-level error carries
 * `ECHECKOUTTIMEOUT`. Checking only the outer error — as this helper first did
 * — silently made every retry a no-op (PLAYA-OS-15).
 */

const RETRYABLE_CODE = "ECHECKOUTTIMEOUT";
const DEFAULT_RETRIES = 2;
const DEFAULT_BASE_DELAY_MS = 200;
/** Bound on how far down a `cause` chain we look (also stops cycles). */
const MAX_CAUSE_DEPTH = 8;

export function isPoolCheckoutTimeout(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (!(current instanceof Error)) return false;
    if ((current as { code?: unknown }).code === RETRYABLE_CODE) return true;
    if (current.message.includes(RETRYABLE_CODE)) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Run `fn`, retrying only on a pool-checkout-timeout error, with a short
 * linear backoff. Any other error rethrows immediately.
 */
export async function withPoolRetry<T>(
  fn: () => Promise<T>,
  { retries = DEFAULT_RETRIES, baseDelayMs = DEFAULT_BASE_DELAY_MS }: { retries?: number; baseDelayMs?: number } = {},
): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= retries || !isPoolCheckoutTimeout(err)) throw err;
      attempt += 1;
      await delay(baseDelayMs * attempt);
    }
  }
}
