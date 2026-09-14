import type { MiddlewareHandler } from "hono";

import { apiKeyAuth } from "./api-key-auth";
import { memberAuth } from "./member-auth";
import { rateLimitByPlan } from "./rate-limit";

/**
 * Bundle apiKeyAuth + rateLimitByPlan into a single ordered pair so each v1
 * sub-router applies them with one `.use("*", ...withApiKey())` call. The
 * order is load-bearing: apiKeyAuth must run first so rateLimitByPlan can
 * read the resolved org and plan from the Hono context.
 *
 * Mounting every domain router at `v1Router.route("/", …)` means each
 * router's `use("*")` also matches every other router's paths (PLA-1207).
 * apiKeyAuth / rateLimitByPlan / memberAuth are idempotent per request so
 * the stack does not re-validate or re-count.
 *
 * Lives in its own file (not in api-key-auth.ts) so api-key-auth.ts and
 * rate-limit.ts don't form an import cycle — rate-limit imports from
 * api-key-auth, and a withApiKey() defined inside api-key-auth would mean
 * api-key-auth also imports from rate-limit.
 */
export function withApiKey(): MiddlewareHandler[] {
  return [apiKeyAuth(), rateLimitByPlan()];
}

/**
 * withApiKey() plus memberAuth(): for routers that serve per-member data and
 * must be able to scope to the signed-in person (PLA-1193). memberAuth runs
 * last because it reads the org resolved by apiKeyAuth. Presence of the member
 * token is optional at the middleware; enforcement is `requireMember(c)` in the
 * handler, so a router can mix org-level and member-scoped endpoints.
 */
export function withApiKeyAndMember(): MiddlewareHandler[] {
  return [apiKeyAuth(), rateLimitByPlan(), memberAuth()];
}
