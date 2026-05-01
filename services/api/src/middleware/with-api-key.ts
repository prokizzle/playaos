import type { MiddlewareHandler } from "hono";

import { apiKeyAuth } from "./api-key-auth.js";
import { rateLimitByPlan } from "./rate-limit.js";

/**
 * Bundle apiKeyAuth + rateLimitByPlan into a single ordered pair so each v1
 * sub-router applies them with one `.use("*", ...withApiKey())` call. The
 * order is load-bearing: apiKeyAuth must run first so rateLimitByPlan can
 * read the resolved org and plan from the Hono context.
 *
 * Lives in its own file (not in api-key-auth.ts) so api-key-auth.ts and
 * rate-limit.ts don't form an import cycle — rate-limit imports from
 * api-key-auth, and a withApiKey() defined inside api-key-auth would mean
 * api-key-auth also imports from rate-limit.
 */
export function withApiKey(): MiddlewareHandler[] {
  return [apiKeyAuth(), rateLimitByPlan()];
}
