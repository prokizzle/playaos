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

// Track unknown plan names we've already warned about so we log once per
// process instead of once per request — config drift is a slow problem and
// log spam from the hot path would obscure other signals.
const warnedUnknownPlans = new Set<string>();

const WINDOW_MS = 60_000;

// Per-tier per-minute request limits. `null` = unlimited (no DB hit).
// `as const` preserves literal keys so `RateLimitedPlanId` derives a closed
// union from the catalog itself; `satisfies` only checks the values are
// `number | null` (it does NOT enforce exhaustiveness against any external
// plan list — there isn't one).
const PER_PLAN_LIMIT = {
  free: 60,
  camp: 600,
  network: null,
} as const satisfies Record<string, number | null>;

export type RateLimitedPlanId = keyof typeof PER_PLAN_LIMIT;

export interface RateLimitDecision {
  allowed: boolean;
  /** Seconds until the current window resets — only set when `allowed === false`. */
  retryAfter?: number;
  /** Effective limit for the plan, or null for unlimited tiers. Surfaced for `X-RateLimit-*` headers. */
  limit: number | null;
  /** Count after this request was attributed (matches Postgres counter). 0 for unlimited tiers. */
  count: number;
}

/** Round a Date down to the start of its containing 1-minute window. */
function windowStartFor(now: Date): Date {
  return new Date(Math.floor(now.getTime() / WINDOW_MS) * WINDOW_MS);
}

/**
 * Increment the org's per-window counter and decide whether the request
 * passes. Network tier (and any plan not in PER_PLAN_LIMIT — treated as
 * unlimited) short-circuits before touching the DB.
 *
 * **DB-failure behavior**: this function does not catch. A failed
 * `db.execute` propagates to the route handler, which returns 500. That is
 * deliberate: silently failing open under DB stress would erase enforcement
 * for the billing system; failing loudly with 500 surfaces the outage in
 * monitoring and is symmetric with how every other DB-backed endpoint
 * handles infrastructure failure.
 */
export async function checkRateLimit(orgId: string, plan: string): Promise<RateLimitDecision> {
  // ApiKeyContext.plan is `string` — faithful to the DB column type. Unknown
  // plans are treated as unlimited (same as network) so a config drift never
  // accidentally rate-limits paying customers to zero. We log the first
  // sighting per process so the drift is visible without spamming the hot path.
  // Object.hasOwn() (not `in`) avoids prototype-chain hits like "__proto__"
  // or "toString" being treated as recognized plans. Empty string ("") gets
  // logged like any other unknown — data corruption deserves a signal.
  const isKnown = Object.hasOwn(PER_PLAN_LIMIT, plan);
  if (!isKnown && !warnedUnknownPlans.has(plan)) {
    warnedUnknownPlans.add(plan);
    // biome-ignore lint/suspicious/noConsole: surface config drift on hot path
    console.warn(`[rate-limits] Unknown plan tier ${JSON.stringify(plan)} — treating as unlimited.`);
  }
  const limit = isKnown ? PER_PLAN_LIMIT[plan as RateLimitedPlanId] : null;
  if (limit === null) {
    return { allowed: true, limit: null, count: 0 };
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
    return { allowed: false, retryAfter, limit, count };
  }

  return { allowed: true, limit, count };
}
