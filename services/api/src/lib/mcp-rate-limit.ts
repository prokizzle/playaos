/**
 * Fixed-window rate limits for the public MCP route (/mcp, PLA-848 / M2). The
 * MCP route is a Next App Router handler hosted via `mcp-handler`, so it sits
 * OUTSIDE the Hono pipeline and can't use the `publicRateLimit()` middleware —
 * it needs its own guard.
 *
 * Three buckets (ADR-136):
 * - **Per IP, no credential** (60/min): discovery and anonymous probing.
 * - **Per IP, with a credential** (1,200/min): a loose ceiling only. Hosted MCP
 *   clients (claude.ai and ChatGPT connectors) call from shared provider egress
 *   IPs, so a tight per-IP limit here would make all of their users share one
 *   bucket.
 * - **Per account** (120/min), after the bearer verifies: the real limit for an
 *   authenticated caller, keyed by Supabase user id, so one user's agent cannot
 *   use up another's capacity behind the same egress IP.
 *
 * IPv6 callers are bucketed by /64 (`clientIpBucketFromHeaders`). The first
 * refusal per bucket per window logs `mcp_rate_limit_hit` (with the IP bucket
 * for the per-IP scopes; never the account id).
 *
 * In-memory + per-instance (Fluid Compute reuses instances): a pragmatic abuse
 * guard, not a distributed quota — same posture as
 * `src/middleware/public-rate-limit.ts`.
 */

import { clientIpBucketFromHeaders } from "./client-ip";
import { logger } from "./logger";

export const MCP_ANONYMOUS_IP_LIMIT = 60;
export const MCP_CREDENTIALED_IP_LIMIT = 1200;
export const MCP_ACCOUNT_LIMIT = 120;
const WINDOW_MS = 60_000;
const CLEANUP_THRESHOLD = 10_000;

interface Bucket {
  count: number;
  resetAt: number;
}

interface FixedWindow {
  /** Count one request; a 429 `Response` if `key` is over `limit`, else null. */
  hit(key: string, now: number): Response | null;
  clear(): void;
}

type Scope = "ip_anonymous" | "ip_credentialed" | "account";

function fixedWindow(limit: number, scope: Scope): FixedWindow {
  const buckets = new Map<string, Bucket>();
  return {
    hit(key, now) {
      let bucket = buckets.get(key);
      if (!bucket || now >= bucket.resetAt) {
        bucket = { count: 0, resetAt: now + WINDOW_MS };
        buckets.set(key, bucket);
      }
      bucket.count += 1;

      if (bucket.count > limit) {
        if (bucket.count === limit + 1) {
          logger.warn({
            level: "warn",
            event: "mcp_rate_limit_hit",
            scope,
            limit,
            ...(scope === "account" ? {} : { ipBucket: key }),
          });
        }
        return tooManyRequests(limit, Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)));
      }

      // Opportunistic prune so the map doesn't grow unbounded across many keys.
      if (buckets.size > CLEANUP_THRESHOLD) {
        for (const [k, b] of buckets) {
          if (now >= b.resetAt) buckets.delete(k);
        }
      }
      return null;
    },
    clear() {
      buckets.clear();
    },
  };
}

function tooManyRequests(limit: number, retryAfter: number): Response {
  return new Response(JSON.stringify({ error: "Too many requests" }), {
    status: 429,
    headers: {
      "Content-Type": "application/json",
      "Retry-After": String(retryAfter),
      "X-RateLimit-Limit": String(limit),
      "X-RateLimit-Remaining": "0",
    },
  });
}

const anonymousByIp = fixedWindow(MCP_ANONYMOUS_IP_LIMIT, "ip_anonymous");
const credentialedByIp = fixedWindow(MCP_CREDENTIALED_IP_LIMIT, "ip_credentialed");
const byAccount = fixedWindow(MCP_ACCOUNT_LIMIT, "account");

/**
 * Per-IP check, before authentication. Returns a 429 `Response` if the caller
 * has exceeded the window, else `null` (let the request through). Emits
 * `Retry-After` + `X-RateLimit-*` headers.
 */
export function checkMcpRateLimit(req: Request): Response | null {
  const ip = clientIpBucketFromHeaders((name) => req.headers.get(name));
  const limiter = req.headers.get("authorization")?.trim() ? credentialedByIp : anonymousByIp;
  return limiter.hit(ip, Date.now());
}

/** Per-account check, after the bearer verified. Same return contract as checkMcpRateLimit. */
export function checkMcpAccountRateLimit(supabaseUserId: string): Response | null {
  return byAccount.hit(supabaseUserId, Date.now());
}

/** Test seam: clear the in-memory buckets between cases. */
export function __resetMcpRateLimit(): void {
  anonymousByIp.clear();
  credentialedByIp.clear();
  byAccount.clear();
}
