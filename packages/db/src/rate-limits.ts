/**
 * Per-tier API rate limiter (PLA-389).
 *
 * Fixed 1-minute windows keyed by (org_id, window_start). Atomic increment
 * via INSERT ... ON CONFLICT DO UPDATE so concurrent requests for the same
 * org never lose increments. Cleanup is handled by a pg_cron job
 * (`cron-rate-limits-cleanup`) that purges rows older than 2 minutes.
 *
 * window_start is computed via date_trunc('minute', now()) inside the upsert
 * so all instances agree on the window boundary regardless of clock skew
 * (PLA-414). retryAfter is derived from the returned window_start so all
 * clock references come from the same Postgres source.
 *
 * All plan tiers are currently unlimited. The limiter remains in place so a
 * future abuse policy can be introduced without changing API middleware.
 */

import { sql } from "drizzle-orm";

import { dbAdmin } from "./client";
import type { PlanId } from "./plans";

const WINDOW_MS = 60_000;

// Per-tier per-minute request limits. `null` = unlimited (no DB hit).
// `satisfies Record<PlanId, ...>` enforces exhaustiveness: adding a new PlanId
// without updating this map is a compile error.
const PER_PLAN_LIMIT = {
  free: null,
  camp: null,
  network: null,
} as const satisfies Record<PlanId, number | null>;

/**
 * Discriminated union of rate-limit outcomes (PLA-410).
 *
 * Narrow on `allowed` to access tier-specific fields:
 * - `allowed: true, limit: number` → request passes; `remaining` is slots left.
 * - `allowed: true, limit: null`  → unlimited tier; no headers emitted.
 * - `allowed: false`              → over limit; `retryAfter` in seconds.
 */
export type RateLimitDecision =
  | { allowed: true; limit: number; remaining: number }
  | { allowed: true; limit: null }
  | { allowed: false; limit: number; retryAfter: number };

/**
 * Increment the org's per-window counter and decide whether the request
 * passes. Network tier short-circuits before touching the DB.
 *
 * **DB-failure behavior**: this function does not catch. A failed
 * `dbAdmin.execute` propagates to the route handler, which returns 500. That is
 * deliberate: silently failing open under DB stress would erase enforcement
 * for the billing system; failing loudly with 500 surfaces the outage in
 * monitoring and is symmetric with how every other DB-backed endpoint
 * handles infrastructure failure.
 */
export async function checkRateLimit(orgId: string, plan: PlanId): Promise<RateLimitDecision> {
  const limit = PER_PLAN_LIMIT[plan];
  if (limit === null) {
    return { allowed: true, limit: null };
  }

  // window_start is computed by Postgres (date_trunc('minute', now())) so all
  // instances agree on the window boundary even with sub-second clock skew
  // between nodes (PLA-414). The RETURNING clause sends window_start back so
  // retryAfter can be derived from the same clock reference.
  const rows = await dbAdmin.execute<{ request_count: number; window_start: Date }>(sql`
    WITH current_window AS (SELECT date_trunc('minute', now()) AS window_start)
    INSERT INTO rate_limits (org_id, window_start, request_count)
    SELECT ${orgId}, window_start, 1 FROM current_window
    ON CONFLICT (org_id, window_start)
    DO UPDATE SET request_count = rate_limits.request_count + 1
    RETURNING request_count, window_start
  `);

  // Postgres guarantees one row from this upsert (the conflict either inserts
  // or updates the existing row). A missing or non-numeric request_count is
  // an infrastructure-level bug; fail loud rather than fall back to 1, which
  // would silently let traffic through every time it happened.
  const row = rows[0];
  if (!row || typeof row.request_count !== "number" || !Number.isFinite(row.request_count)) {
    throw new Error("[rate-limits] upsert returned no usable request_count row");
  }
  const count = row.request_count;

  if (count > limit) {
    const windowEnd = row.window_start.getTime() + WINDOW_MS;
    const retryAfter = Math.max(1, Math.ceil((windowEnd - Date.now()) / 1000));
    return { allowed: false, limit, retryAfter };
  }

  return { allowed: true, limit, remaining: Math.max(0, limit - count) };
}
