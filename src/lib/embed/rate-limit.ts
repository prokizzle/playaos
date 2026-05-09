/**
 * In-process rate limiter for public embed API endpoints.
 *
 * Limit: 60 requests per minute per org (PLA-402, scoped to orgId per PLA-473).
 * Keying by orgId bounds memory to the number of active orgs rather than the
 * number of unique camp keys, and prevents a single org from routing around
 * per-key limits by registering multiple keys.
 *
 * Same trade-off as src/lib/google/rate-limit.ts: each serverless instance
 * has its own store, so the effective limit scales with instance count.
 * For a strict global limit, replace the store with a Supabase KV or Redis.
 *
 * Uses a fixed-window algorithm: the counter resets when `resetAt` elapses.
 * This allows a burst of 2× MAX_REQUESTS across a window boundary (60 requests
 * just before resetAt + 60 immediately after). A token-bucket or sliding-window
 * would prevent that burst but adds complexity; acceptable for initial groundwork.
 */

const MAX_REQUESTS = 60;
const WINDOW_MS = 60_000; // 1 minute
const CLEANUP_INTERVAL_MS = 60_000;

interface Entry {
  count: number;
  resetAt: number;
}

const store = new Map<string, Entry>();
let lastCleanup = Date.now();

function cleanup(now: number): void {
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) return;
  for (const [key, entry] of store) {
    if (entry.resetAt <= now) store.delete(key);
  }
  lastCleanup = now;
}

/**
 * Check whether an org is within rate limits.
 * Returns `true` if the request is allowed, `false` if it should be rejected.
 */
export function checkEmbedRateLimit(orgId: string): boolean {
  const now = Date.now();
  cleanup(now);

  const entry = store.get(orgId);
  if (!entry || entry.resetAt <= now) {
    store.set(orgId, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_REQUESTS) return false;
  entry.count += 1;
  return true;
}

/** Expose the window size as a constant for tests and documentation. */
export const EMBED_RATE_LIMIT_MAX = MAX_REQUESTS;
export const EMBED_RATE_LIMIT_WINDOW_MS = WINDOW_MS;
