/**
 * In-process rate limiter for auth.playaos.app API endpoints (PLA-572).
 *
 * Two buckets, both must have capacity (mirrors `src/lib/embed/rate-limit.ts`
 * — adapted from `(orgId, ip)` to `(clientId, ip)` since these endpoints are
 * keyed by OAuth client rather than org):
 *   1. Per-client: 60 req/min — bounds total per-integration load.
 *   2. Per-(client, ip): 20 req/min — bounds single-actor abuse from any one IP.
 *
 * Rejected requests increment NEITHER counter, so a denial from one bucket
 * does not consume capacity from the other.
 *
 * Same trade-off as the embed limiter: each serverless instance has its own
 * store, so the effective limit scales with instance count. For a strict
 * global limit, replace the store with a KV / Redis. Fixed-window algorithm
 * matches the embed limiter for parity — a token-bucket would prevent the 2×
 * burst across a window boundary but adds complexity.
 */

const PER_CLIENT_MAX_REQUESTS = 60;
const PER_CLIENT_WINDOW_MS = 60_000; // 1 minute

const PER_CLIENT_IP_MAX_REQUESTS = 20;
const PER_CLIENT_IP_WINDOW_MS = 60_000;

const CLEANUP_INTERVAL_MS = 60_000;

interface Entry {
  count: number;
  resetAt: number;
}

const clientStore = new Map<string, Entry>();
let lastClientCleanup = Date.now();

const clientIpStore = new Map<string, Entry>();
let lastClientIpCleanup = Date.now();

function cleanupClient(now: number): void {
  if (now - lastClientCleanup < CLEANUP_INTERVAL_MS) return;
  for (const [key, entry] of clientStore) {
    if (entry.resetAt <= now) clientStore.delete(key);
  }
  lastClientCleanup = now;
}

function cleanupClientIp(now: number): void {
  if (now - lastClientIpCleanup < CLEANUP_INTERVAL_MS) return;
  for (const [key, entry] of clientIpStore) {
    if (entry.resetAt <= now) clientIpStore.delete(key);
  }
  lastClientIpCleanup = now;
}

/**
 * Check whether an auth-API request is within rate limits.
 *
 * Applies two buckets; both must have capacity:
 *   1. Per-client: 60 req/min
 *   2. Per-(client, ip): 20 req/min
 *
 * Returns `true` if the request is allowed, `false` otherwise. Increments
 * both counters when allowed; increments neither when rejected.
 */
export function checkAuthApiRateLimit(clientId: string, ip: string): boolean {
  const now = Date.now();
  cleanupClient(now);
  cleanupClientIp(now);

  const clientEntry = clientStore.get(clientId);
  const clientAtLimit =
    clientEntry !== undefined && clientEntry.resetAt > now && clientEntry.count >= PER_CLIENT_MAX_REQUESTS;
  if (clientAtLimit) return false;

  const ipKey = `${clientId}:${ip}`;
  const ipEntry = clientIpStore.get(ipKey);
  const ipAtLimit = ipEntry !== undefined && ipEntry.resetAt > now && ipEntry.count >= PER_CLIENT_IP_MAX_REQUESTS;
  if (ipAtLimit) return false;

  // Both have capacity — commit by incrementing each store.
  if (!clientEntry || clientEntry.resetAt <= now) {
    clientStore.set(clientId, { count: 1, resetAt: now + PER_CLIENT_WINDOW_MS });
  } else {
    clientEntry.count += 1;
  }

  if (!ipEntry || ipEntry.resetAt <= now) {
    clientIpStore.set(ipKey, { count: 1, resetAt: now + PER_CLIENT_IP_WINDOW_MS });
  } else {
    ipEntry.count += 1;
  }

  return true;
}

/** Test-only: clear both rate-limit stores so each test starts fresh. */
export function _clearAuthApiRateLimitStoresForTests(): void {
  clientStore.clear();
  clientIpStore.clear();
}

export const AUTH_API_RATE_LIMIT_MAX_PER_CLIENT = PER_CLIENT_MAX_REQUESTS;
export const AUTH_API_RATE_LIMIT_WINDOW_MS_PER_CLIENT = PER_CLIENT_WINDOW_MS;
export const AUTH_API_RATE_LIMIT_MAX_PER_CLIENT_IP = PER_CLIENT_IP_MAX_REQUESTS;
export const AUTH_API_RATE_LIMIT_WINDOW_MS_PER_CLIENT_IP = PER_CLIENT_IP_WINDOW_MS;
