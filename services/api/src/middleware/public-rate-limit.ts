import type { Context, MiddlewareHandler } from "hono";

import { TooManyRequestsError } from "../lib/errors";

interface Bucket {
  count: number;
  resetAt: number;
}

const DEFAULT_LIMIT = 60;
const DEFAULT_WINDOW_MS = 60_000;
const CLEANUP_THRESHOLD = 10_000;

/**
 * IP-based fixed-window rate limit for the anonymous /api/public/* surface
 * (PLA-843). The api-key limiter (rateLimitByPlan) keys off org + plan and so
 * can't gate anonymous traffic — public endpoints need their own guard.
 *
 * In-memory + per-instance (Fluid Compute reuses instances): a pragmatic abuse
 * guard, not a distributed quota, and noisy behind shared NATs. On exceed it
 * throws TooManyRequestsError, which the global error handler maps to 429 +
 * Retry-After + a structured rate_limit_hit log line. X-RateLimit-* headers are
 * emitted so clients can self-throttle.
 */
export function publicRateLimit(options: { limit?: number; windowMs?: number } = {}): MiddlewareHandler {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const buckets = new Map<string, Bucket>();

  return async (c: Context, next) => {
    const ip = clientIp(c);
    const now = Date.now();

    let bucket = buckets.get(ip);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(ip, bucket);
    }
    bucket.count += 1;

    c.header("X-RateLimit-Limit", String(limit));

    if (bucket.count > limit) {
      c.header("X-RateLimit-Remaining", "0");
      throw new TooManyRequestsError(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)));
    }

    c.header("X-RateLimit-Remaining", String(limit - bucket.count));

    // Opportunistic prune so the map doesn't grow unbounded across many IPs.
    if (buckets.size > CLEANUP_THRESHOLD) {
      for (const [key, b] of buckets) {
        if (now >= b.resetAt) buckets.delete(key);
      }
    }

    await next();
  };
}

/** Resolve the client IP from proxy headers (Vercel sets x-forwarded-for). */
function clientIp(c: Context): string {
  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return c.req.header("x-real-ip")?.trim() || "unknown";
}
