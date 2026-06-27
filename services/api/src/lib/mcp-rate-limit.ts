/**
 * IP-based fixed-window rate limit for the anonymous public MCP route (/mcp,
 * PLA-848 / M2). The MCP route is a Next App Router handler hosted via
 * `mcp-handler`, so it sits OUTSIDE the Hono pipeline and can't use the
 * `publicRateLimit()` middleware — it needs its own guard.
 *
 * In-memory + per-instance (Fluid Compute reuses instances): a pragmatic abuse
 * guard, not a distributed quota, and noisy behind shared NATs — same posture
 * as `src/middleware/public-rate-limit.ts`.
 */

const LIMIT = 60;
const WINDOW_MS = 60_000;
const CLEANUP_THRESHOLD = 10_000;

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return req.headers.get("x-real-ip") || "unknown";
}

/**
 * Returns a 429 `Response` if the caller has exceeded the window, else `null`
 * (let the request through). Emits `Retry-After` + `X-RateLimit-*` headers.
 */
export function checkMcpRateLimit(req: Request): Response | null {
  const ip = clientIp(req);
  const now = Date.now();

  let bucket = buckets.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + WINDOW_MS };
    buckets.set(ip, bucket);
  }
  bucket.count += 1;

  if (bucket.count > LIMIT) {
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Retry-After": String(retryAfter),
        "X-RateLimit-Limit": String(LIMIT),
        "X-RateLimit-Remaining": "0",
      },
    });
  }

  // Opportunistic prune so the map doesn't grow unbounded across many IPs.
  if (buckets.size > CLEANUP_THRESHOLD) {
    for (const [key, b] of buckets) {
      if (now >= b.resetAt) buckets.delete(key);
    }
  }

  return null;
}

/** Test seam: clear the in-memory buckets between cases. */
export function __resetMcpRateLimit(): void {
  buckets.clear();
}
