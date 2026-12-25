/**
 * Per-API-key abuse limiter (PLA-389, per-key since ADR-136).
 *
 * Fixed 1-minute windows keyed by (key_id, bucket, window_start) in
 * api_key_rate_limits.
 * Atomic increment via INSERT ... ON CONFLICT DO UPDATE so concurrent requests
 * on the same key never lose increments. A key has up to three kinds of
 * bucket: KEY_BUCKET for org-level and anonymous requests, one bucket per
 * member for requests with a verified member token, and MEMBERS_BUCKET, a
 * ceiling on all member buckets together. Cleanup is handled by a pg_cron job
 * (`cron-api-key-rate-limits-cleanup`) that purges rows older than 2 minutes.
 *
 * window_start is computed via date_trunc('minute', now()) inside the upsert
 * so all instances agree on the window boundary regardless of clock skew
 * (PLA-414). retryAfter compares that Postgres window_start with the app
 * clock (`Date.now()`), so it mixes two clocks: skew between the app and the
 * database moves retryAfter by the skew (clamped to at least 1s). With NTP
 * on both sides that is milliseconds.
 *
 * The bucket is per key, not per org (ADR-136): one leaked or runaway key, or a
 * member surge on a camp website's key, must not 429 every other caller in the
 * camp. Limits are parameters so the caller resolves them from the key row
 * (`api_keys.rate_limit_per_minute ?? DEFAULT_KEY_REQUESTS_PER_MINUTE`).
 */

import { sql } from "drizzle-orm";

import { dbAdmin } from "./client";

const WINDOW_MS = 60_000;

/**
 * Default per-key API abuse limit: requests per key per 1-minute window, used
 * when `api_keys.rate_limit_per_minute` is NULL. 600/min was chosen on
 * 2026-12-25 when the plan model was removed (it was the old per-org figure).
 * First-party camp-site keys get a higher per-key value set on the row
 * (ADR-136).
 */
export const DEFAULT_KEY_REQUESTS_PER_MINUTE = 600;

/**
 * Default per-member limit inside a key (requests per member per minute). A
 * request that carries a verified member token (`X-PlayaOS-Member-Token`) is
 * counted in that member's own bucket instead of the key's bucket, so
 * anonymous traffic through a camp website's key cannot use up the capacity
 * its signed-in members need, and one member cannot use up everyone else's.
 * 300/min is about 18 open tabs of idle polling (16 API calls/min each,
 * ADR-136) or 150 proxied page loads a minute.
 */
export const DEFAULT_MEMBER_REQUESTS_PER_MINUTE = 300;

/**
 * Ceiling on all member buckets of one key together, as a multiple of the
 * key's own limit. A member token is checked only for a valid signature here,
 * not for membership of the key's org (that costs a lookup), and anyone can
 * create an account. Without this ceiling a stolen key plus N self-made
 * accounts would get N member buckets.
 */
export const MEMBERS_CEILING_MULTIPLIER = 5;

/** Bucket for requests with no verified member token: org-level and anonymous traffic. */
export const KEY_BUCKET = "key";
/** Bucket for all member-token requests of one key together (the ceiling above). */
export const MEMBERS_BUCKET = "members";

/** Bucket name for one member's requests, by Supabase user id. */
export function memberBucket(supabaseUserId: string): string {
  return `member:${supabaseUserId}`;
}

/** One counter to increment for a request, with its limit per 1-minute window. */
export interface RateLimitBucket {
  /** KEY_BUCKET, MEMBERS_BUCKET or memberBucket(sub). At most 64 characters. */
  name: string;
  limit: number;
}

const MAX_BUCKETS_PER_CHECK = 3;
const MAX_BUCKET_NAME_LENGTH = 64;

/**
 * Discriminated union of rate-limit outcomes (PLA-410).
 *
 * Narrow on `allowed` to access the outcome-specific fields:
 * - `allowed: true`  → request passes; `remaining` is slots left in the
 *   tightest bucket, and `limit`/`bucket` name that bucket.
 * - `allowed: false` → over limit; `retryAfter` in seconds; `limit`/`bucket`
 *   name the bucket that is over.
 */
export type RateLimitDecision =
  | { allowed: true; limit: number; remaining: number; bucket: string }
  | { allowed: false; limit: number; retryAfter: number; bucket: string };

type CounterRow = { bucket: string; request_count: number; window_start_ms: number };

/**
 * Increment the key's per-window counters and decide whether the request
 * passes. `limitOrBuckets` is either one limit for the key's own bucket
 * (KEY_BUCKET) or a list of buckets, every one of which must stay within its
 * limit. Limits must be positive integers and bucket names unique; anything
 * else throws, since a bad limit would silently allow or deny everything.
 *
 * Every bucket is counted, even when another one is over: the upsert runs
 * before the decision.
 *
 * **DB-failure behavior**: this function does not catch. A failed
 * `dbAdmin.execute` (or an unusable row) rejects, and the caller decides. The
 * API middleware (`rateLimitByKey` in services/api) then counts the request in
 * memory for that instance instead, so a database problem never turns the
 * limit off and never becomes a 500 on every API request.
 */
export async function checkRateLimit(
  keyId: string,
  limitOrBuckets: number | readonly RateLimitBucket[],
): Promise<RateLimitDecision> {
  const buckets = normalizeBuckets(limitOrBuckets);

  // window_start is computed by Postgres (date_trunc('minute', now())) so all
  // instances agree on the window boundary even with sub-second clock skew
  // between nodes (PLA-414). The RETURNING clause sends window_start back so
  // retryAfter can be derived from the same clock reference.
  //
  // window_start comes back as epoch milliseconds, not a timestamptz: the
  // drizzle postgres-js driver turns off date parsing, so a timestamptz arrives
  // as a string. Reading it as a Date crashed every over-limit request with a
  // TypeError (found 2026-12-25, when enforcement first ran against a real DB).
  // float8 is parsed to a JS number.
  //
  // Buckets are sorted by name, so every statement locks a key's rows in the
  // same order and two concurrent multi-bucket upserts cannot deadlock.
  const values = sql.join(
    buckets.map((b) => sql`(${b.name}::text)`),
    sql`, `,
  );
  const rows = await dbAdmin.execute<CounterRow>(sql`
    WITH current_window AS (SELECT date_trunc('minute', now()) AS window_start)
    INSERT INTO api_key_rate_limits (key_id, bucket, window_start, request_count)
    SELECT ${keyId}::uuid, v.bucket, w.window_start, 1
    FROM (VALUES ${values}) AS v(bucket) CROSS JOIN current_window w
    ON CONFLICT (key_id, bucket, window_start)
    DO UPDATE SET request_count = api_key_rate_limits.request_count + 1
    RETURNING bucket, request_count, (extract(epoch FROM window_start) * 1000)::float8 AS window_start_ms
  `);

  // Postgres guarantees one row per bucket from this upsert (each conflict
  // either inserts or updates). A missing or non-numeric field is an
  // infrastructure-level bug; fail loud rather than fall back to 1, which
  // would silently let traffic through every time it happened.
  const counted = buckets.map((b) => ({ ...b, row: usableRow(rows, b.name) }));

  const over = counted.find((b) => b.row.request_count > b.limit);
  if (over) {
    const windowEnd = over.row.window_start_ms + WINDOW_MS;
    const retryAfter = Math.max(1, Math.ceil((windowEnd - Date.now()) / 1000));
    return { allowed: false, limit: over.limit, retryAfter, bucket: over.name };
  }

  const tightest = counted.reduce((a, b) => (b.limit - b.row.request_count < a.limit - a.row.request_count ? b : a));
  return {
    allowed: true,
    limit: tightest.limit,
    remaining: Math.max(0, tightest.limit - tightest.row.request_count),
    bucket: tightest.name,
  };
}

function normalizeBuckets(limitOrBuckets: number | readonly RateLimitBucket[]): RateLimitBucket[] {
  const buckets =
    typeof limitOrBuckets === "number" ? [{ name: KEY_BUCKET, limit: limitOrBuckets }] : [...limitOrBuckets];
  if (buckets.length === 0 || buckets.length > MAX_BUCKETS_PER_CHECK) {
    throw new Error(`[rate-limits] expected 1 to ${MAX_BUCKETS_PER_CHECK} buckets, got ${buckets.length}`);
  }
  for (const b of buckets) {
    if (!Number.isSafeInteger(b.limit) || b.limit <= 0) {
      throw new Error(`[rate-limits] limit must be a positive integer, got ${String(b.limit)}`);
    }
    if (b.name.length === 0 || b.name.length > MAX_BUCKET_NAME_LENGTH) {
      throw new Error(`[rate-limits] bucket name must be 1 to ${MAX_BUCKET_NAME_LENGTH} characters`);
    }
  }
  if (new Set(buckets.map((b) => b.name)).size !== buckets.length) {
    throw new Error("[rate-limits] bucket names must be unique");
  }
  return buckets.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function usableRow(rows: readonly CounterRow[], bucket: string): CounterRow {
  const row = rows.find((r) => r.bucket === bucket);
  if (
    !row ||
    typeof row.request_count !== "number" ||
    !Number.isFinite(row.request_count) ||
    typeof row.window_start_ms !== "number" ||
    !Number.isFinite(row.window_start_ms)
  ) {
    throw new Error("[rate-limits] upsert returned no usable row");
  }
  return row;
}
