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

    if (!decision.allowed) {
      // Emit limit headers on 429 too — clients need limit/remaining to
      // self-throttle without trial-and-error (Greptile, PR review).
      c.header("X-RateLimit-Limit", String(decision.limit));
      c.header("X-RateLimit-Remaining", "0");
      throw new TooManyRequestsError(decision.retryAfter);
    }

    if (decision.limit !== null) {
      c.header("X-RateLimit-Limit", String(decision.limit));
      c.header("X-RateLimit-Remaining", String(decision.remaining));
    }

    await next();
  };
}
