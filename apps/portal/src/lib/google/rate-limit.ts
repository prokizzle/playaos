// In-memory, per-process rate limiter for OAuth callback protection.
// Each serverless instance has its own store; entries are lost on cold starts.
// In serverless, the effective limit is MAX_REQUESTS * number_of_instances per window.
// For stricter global limits, use a shared store (Redis, DB, or edge KV).

const MAX_REQUESTS = 10;
const WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const CLEANUP_INTERVAL_MS = 60 * 1000; // 1 minute

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateLimitEntry>();
let lastCleanup = Date.now();

/**
 * Check if an IP is within rate limits.
 * Returns true if allowed, false if rate limited.
 */
export function checkRateLimit(ip: string): boolean {
  const now = Date.now();

  // Periodic cleanup instead of every request
  if (now - lastCleanup > CLEANUP_INTERVAL_MS) {
    for (const [key, entry] of store) {
      if (entry.resetAt <= now) {
        store.delete(key);
      }
    }
    lastCleanup = now;
  }

  const entry = store.get(ip);

  if (!entry || entry.resetAt <= now) {
    store.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }

  if (entry.count >= MAX_REQUESTS) {
    return false;
  }

  entry.count++;
  return true;
}
