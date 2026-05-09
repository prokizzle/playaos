/**
 * Per-tier API rate limiter (PLA-389).
 *
 * Fixed 1-minute windows keyed by (org_id, window_start). Atomic increment
 * via INSERT ... ON CONFLICT DO UPDATE so concurrent requests for the same
 * org never lose increments. Cleanup is handled by a pg_cron job
 * (`cron-rate-limits-cleanup`) that purges rows older than 2 minutes.
 *
 * Limits:
 *   - free:    60 requests / minute
 *   - camp:   600 requests / minute
 *   - network: unlimited (handler short-circuits before any SQL)
 */

import { sql } from "drizzle-orm";

import { db } from "./client";
import type { PlanId } from "./plans";

const WINDOW_MS = 60_000;

// Per-tier per-minute request limits. `null` = unlimited (no DB hit).
// `satisfies Record<PlanId, ...>` enforces exhaustiveness: adding a new PlanId
// without updating this map is a compile error.
const PER_PLAN_LIMIT = {
  free: 60,
  camp: 600,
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

/** Round a Date down to the start of its containing 1-minute window. */
function windowStartFor(now: Date): Date {
  return new Date(Math.floor(now.getTime() / WINDOW_MS) * WINDOW_MS);
}

/**
 * Increment the org's per-window counter and decide whether the request
 * passes. Network tier short-circuits before touching the DB.
 *
 * **DB-failure behavior**: this function does not catch. A failed
 * `db.execute` propagates to the route handler, which returns 500. That is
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

  const now = new Date();
  const windowStart = windowStartFor(now);

  // postgres-js's db.execute returns a RowList (array-like) directly — index 0
  // is the first row, not result.rows[0].
  const rows = await db.execute<{ request_count: number }>(sql`
    INSERT INTO rate_limits (org_id, window_start, request_count)
    VALUES (${orgId}, ${windowStart.toISOString()}, 1)
    ON CONFLICT (org_id, window_start)
    DO UPDATE SET request_count = rate_limits.request_count + 1
    RETURNING request_count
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
    const retryAfter = Math.max(1, Math.ceil((windowStart.getTime() + WINDOW_MS - now.getTime()) / 1000));
    return { allowed: false, limit, retryAfter };
  }

  return { allowed: true, limit, remaining: Math.max(0, limit - count) };
}
