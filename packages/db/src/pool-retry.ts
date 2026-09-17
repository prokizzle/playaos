/**
 * Retry helper for the Supavisor pooler's transient `ECHECKOUTTIMEOUT` —
 * "unable to check out connection from the pool ... in Transaction mode".
 * Seen on `/mcp` under connection bursts (Sentry PLAYA-OS-15): the pooler
 * itself (not our local `postgres.js` pool, capped at `max: 3` per
 * PLA-1037) rejects a query when every backend connection is checked out.
 * It clears within milliseconds once another caller's transaction ends, so a
 * short bounded retry turns a hard failure into a slower success instead of
 * an unhandled rejection.
 */

const RETRYABLE_CODE = "ECHECKOUTTIMEOUT";
const DEFAULT_RETRIES = 2;
const DEFAULT_BASE_DELAY_MS = 200;

export function isPoolCheckoutTimeout(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (err as { code?: unknown }).code === RETRYABLE_CODE || err.message.includes(RETRYABLE_CODE);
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
