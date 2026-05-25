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

/**
 * Per-IP, per-org rate limit for anonymous embed endpoints (PLA-481).
 *
 * Anonymous endpoints (no bearer JWT) need stricter per-IP protection than the
 * camp-key-authenticated endpoints — a leaked camp key would otherwise let a
 * single attacker exhaust an org's per-org bucket from any number of clients.
 *
 * The bucket is keyed by `${orgId}:${ip}` so the same IP can submit to
 * multiple orgs without crossing buckets — legitimate when one user's home
 * network applies to multiple camps.
 */
const ANON_PER_IP_MAX_REQUESTS = 20;
const ANON_PER_IP_WINDOW_MS = 60_000;
const anonPerIpStore = new Map<string, Entry>();
let lastAnonPerIpCleanup = Date.now();

function cleanupAnonPerIp(now: number): void {
  if (now - lastAnonPerIpCleanup < CLEANUP_INTERVAL_MS) return;
  for (const [key, entry] of anonPerIpStore) {
    if (entry.resetAt <= now) anonPerIpStore.delete(key);
  }
  lastAnonPerIpCleanup = now;
}

/**
 * Check whether an anonymous embed request is within rate limits.
 *
 * Applies two buckets; both must have capacity:
 *   1. Per-org: 60 req/min (shared with authenticated endpoints — bounds total org load)
 *   2. Per-(org, ip): 20 req/min (anonymous-only — bounds single-actor abuse)
 *
 * Returns `true` if the request is allowed, `false` otherwise. Increments both
 * counters when allowed; increments neither when rejected, so a rejected request
 * does not consume capacity from the bucket that would have allowed it.
 */
export function checkAnonymousEmbedRateLimit(orgId: string, ip: string): boolean {
  const now = Date.now();
  cleanup(now);
  cleanupAnonPerIp(now);

  const orgEntry = store.get(orgId);
  const orgAtLimit = orgEntry !== undefined && orgEntry.resetAt > now && orgEntry.count >= MAX_REQUESTS;
  if (orgAtLimit) return false;

  const ipKey = `${orgId}:${ip}`;
  const ipEntry = anonPerIpStore.get(ipKey);
  const ipAtLimit = ipEntry !== undefined && ipEntry.resetAt > now && ipEntry.count >= ANON_PER_IP_MAX_REQUESTS;
  if (ipAtLimit) return false;

  // Both have capacity — commit by incrementing each store.
  if (!orgEntry || orgEntry.resetAt <= now) {
    store.set(orgId, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    orgEntry.count += 1;
  }

  if (!ipEntry || ipEntry.resetAt <= now) {
    anonPerIpStore.set(ipKey, { count: 1, resetAt: now + ANON_PER_IP_WINDOW_MS });
  } else {
    ipEntry.count += 1;
  }

  return true;
}

/** Test-only: clear both rate-limit stores so each test starts fresh. */
export function _clearRateLimitStoresForTests(): void {
  store.clear();
  anonPerIpStore.clear();
}

export const ANON_EMBED_RATE_LIMIT_MAX_PER_IP = ANON_PER_IP_MAX_REQUESTS;
export const ANON_EMBED_RATE_LIMIT_WINDOW_MS_PER_IP = ANON_PER_IP_WINDOW_MS;
