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

import { FixedWindowRateLimitStore } from "./fixed-window-rate-limit";

const PER_CLIENT_MAX_REQUESTS = 60;
const PER_CLIENT_WINDOW_MS = 60_000; // 1 minute

const PER_CLIENT_IP_MAX_REQUESTS = 20;
const PER_CLIENT_IP_WINDOW_MS = 60_000;

const CLEANUP_INTERVAL_MS = 60_000;

const clientStore = new FixedWindowRateLimitStore(PER_CLIENT_MAX_REQUESTS, PER_CLIENT_WINDOW_MS, CLEANUP_INTERVAL_MS);
const clientIpStore = new FixedWindowRateLimitStore(
  PER_CLIENT_IP_MAX_REQUESTS,
  PER_CLIENT_IP_WINDOW_MS,
  CLEANUP_INTERVAL_MS,
);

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

  if (clientStore.isAtLimit(clientId, now)) return false;

  const ipKey = `${clientId}:${ip}`;
  if (clientIpStore.isAtLimit(ipKey, now)) return false;

  // Both have capacity — commit by incrementing each store.
  clientStore.increment(clientId, now);
  clientIpStore.increment(ipKey, now);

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
