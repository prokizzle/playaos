import { checkRateLimit } from "@playa-os/db";
import type { Context, MiddlewareHandler } from "hono";

import { TooManyRequestsError } from "../lib/errors.js";
import { getApiKey } from "./api-key-auth.js";

/**
 * Per-tier API rate limiting (PLA-389). Must run AFTER apiKeyAuth() so the
 * ApiKeyContext (orgId + plan) is on the Hono context. On exceed: throws
 * TooManyRequestsError carrying retryAfter, which the global error handler
 * maps to 429 + Retry-After. On allow: forwards X-RateLimit-* headers so
 * clients can self-throttle without trial-and-error.
 */
export function rateLimitByPlan(): MiddlewareHandler {
  return async (c: Context, next) => {
    const apiKey = getApiKey(c);
    const decision = await checkRateLimit(apiKey.orgId, apiKey.plan);

    if (decision.limit !== null) {
      c.header("X-RateLimit-Limit", String(decision.limit));
      c.header("X-RateLimit-Remaining", String(Math.max(0, decision.limit - decision.count)));
    }

    if (!decision.allowed) {
      // checkRateLimit always sets retryAfter when allowed=false; the
      // non-null assertion documents that contract at the call site.
      // biome-ignore lint/style/noNonNullAssertion: invariant of RateLimitDecision
      throw new TooManyRequestsError(decision.retryAfter!);
    }

    await next();
  };
}
