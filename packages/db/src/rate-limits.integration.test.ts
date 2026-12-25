/**
 * Integration test: checkRateLimit enforces per-API-key buckets against a real
 * Postgres (ADR-136).
 *
 * These tests drive the api_key_rate_limits upsert, the 429 decision and
 * retryAfter against the real table: concurrent requests must each get a
 * distinct count (the atomic upsert loses no increments), request limit + 1 in
 * the same window is denied, a denied key leaves the org's other keys
 * untouched, the counters cascade away with their key, and
 * api_keys.rate_limit_per_minute round-trips through validateApiKey.
 *
 * Fixed windows make the tests sensitive to the minute boundary. Each test
 * first waits for a fresh window if the current one is nearly over (by the
 * database clock, which is the clock the limiter uses), and asserts that all
 * of its requests landed in one window. If the window still rolled over, the
 * test retries once.
 *
 * Requires REQUIRE_RLS_TESTS and DATABASE_URL pointing at an isolated local Supabase instance
 * (`supabase start && supabase db reset --local`). Skips cleanly when
 * DATABASE_URL is absent so the regular CI unit-test job is unaffected.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApiKey, validateApiKey } from "./api-keys";
import { dbAdmin } from "./client";
import {
  checkRateLimit,
  DEFAULT_KEY_REQUESTS_PER_MINUTE,
  KEY_BUCKET,
  MEMBERS_BUCKET,
  memberBucket,
  type RateLimitDecision,
} from "./rate-limits";

const hasDb = !!process.env.DATABASE_URL && !!process.env.REQUIRE_RLS_TESTS;

// Stable slug so the INSERT is idempotent across multiple local runs.
const TEST_ORG_SLUG = "org-integration-test-key-rate-limits";

// Start a test only with at least this many seconds left in the DB's window.
const MIN_SECONDS_LEFT_IN_WINDOW = 15;

// A small limit keeps the over-limit test fast; the limit is a parameter, so
// the code path is the same as for the 600 default.
const SMALL_LIMIT = 25;

// A type alias, not an interface: dbAdmin.execute<T> needs T to satisfy Record<string, unknown>.
type CounterRow = {
  bucket: string;
  window_start_ms: number;
  request_count: number;
};

async function waitForRoomInWindow(): Promise<void> {
  const rows = await dbAdmin.execute<{ seconds_left: number }>(sql`
    SELECT extract(epoch FROM date_trunc('minute', now()) + interval '1 minute' - now())::float8 AS seconds_left
  `);
  const secondsLeft = Number(rows[0]?.seconds_left);
  if (secondsLeft < MIN_SECONDS_LEFT_IN_WINDOW) {
    // Sleep into the next window, plus a margin for clock reads.
    await new Promise((resolve) => setTimeout(resolve, (secondsLeft + 0.5) * 1000));
  }
}

async function counterRows(keyId: string): Promise<CounterRow[]> {
  return dbAdmin.execute<CounterRow>(sql`
    SELECT bucket, (extract(epoch FROM window_start) * 1000)::float8 AS window_start_ms, request_count
    FROM api_key_rate_limits WHERE key_id = ${keyId} ORDER BY window_start, bucket
  `);
}

/**
 * Run `attempt` in a fresh window. If its requests straddled a window
 * boundary (more than one counter row for any watched key), clear the
 * counters and retry once.
 */
async function inOneWindow(keyIds: string[], attempt: () => Promise<void>): Promise<void> {
  for (let run = 1; run <= 2; run++) {
    for (const keyId of keyIds) {
      await dbAdmin.execute(sql`DELETE FROM api_key_rate_limits WHERE key_id = ${keyId}`);
    }
    await waitForRoomInWindow();
    await attempt();
    const windows = await Promise.all(
      keyIds.map(async (keyId) => new Set((await counterRows(keyId)).map((r) => r.window_start_ms)).size),
    );
    if (windows.every((n) => n <= 1)) return;
  }
  throw new Error("requests straddled a rate-limit window boundary twice");
}

function burst(keyId: string, count: number, limit: number): Promise<RateLimitDecision[]> {
  return Promise.all(Array.from({ length: count }, () => checkRateLimit(keyId, limit)));
}

describe.skipIf(!hasDb)("checkRateLimit — per-API-key buckets (integration)", () => {
  let testOrgId: string;
  let keyA: string;
  let keyB: string;

  beforeAll(async () => {
    // Seed a dedicated test org, keyed by its unique slug (chosen so it never
    // collides with a real org). ON CONFLICT (slug) makes re-runs idempotent even
    // if a previous teardown failed.
    const rows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES ('Integration Test — Key Rate Limits (ADR-136)', ${TEST_ORG_SLUG})
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    testOrgId = rows[0].id;
    // Leftover keys from an earlier failed run would only add noise; their
    // counters cascade with them.
    await dbAdmin.execute(sql`DELETE FROM api_keys WHERE org_id = ${testOrgId}`);
    keyA = (await createApiKey({ orgId: testOrgId, name: "rate-limit key A", scopes: [] })).id;
    keyB = (await createApiKey({ orgId: testOrgId, name: "rate-limit key B", scopes: [] })).id;
  });

  afterAll(async () => {
    if (!testOrgId) return;
    await dbAdmin.execute(sql`DELETE FROM api_keys WHERE org_id = ${testOrgId}`);
    await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${testOrgId}`);
  });

  // Weak evidence only. dbAdmin's pool has max: 3 connections (client.ts), so at
  // most 3 of these upserts run at the same moment and the rest queue in the
  // client. The no-lost-increments guarantee comes from the single-statement
  // INSERT ... ON CONFLICT DO UPDATE, not from this test: a rewrite to
  // SELECT-then-UPDATE would race on 3 connections and fail here only sometimes.
  it("counts 100 concurrent requests on one key exactly, with no lost increments", async () => {
    const n = 100;
    const limit = DEFAULT_KEY_REQUESTS_PER_MINUTE;
    let decisions: RateLimitDecision[] = [];

    await inOneWindow([keyA], async () => {
      decisions = await burst(keyA, n, limit);
    });

    // Every request saw a distinct count 1..n, so remaining is distinct too.
    const remaining = decisions.map((d) => {
      if (!d.allowed) throw new Error(`unexpected decision ${JSON.stringify(d)}`);
      return d.remaining;
    });
    const expected = Array.from({ length: n }, (_, i) => limit - 1 - i);
    expect(remaining.sort((a, b) => b - a)).toEqual(expected);

    const rows = await counterRows(keyA);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.request_count).toBe(n);
  }, 60_000);

  it("allows exactly the limit in one window, denies the next request, and leaves the org's other key alone", async () => {
    let first: RateLimitDecision[] = [];
    let over: RateLimitDecision | undefined;
    let other: RateLimitDecision | undefined;
    let overAt = 0;

    await inOneWindow([keyA, keyB], async () => {
      first = await burst(keyA, SMALL_LIMIT, SMALL_LIMIT);
      over = await checkRateLimit(keyA, SMALL_LIMIT);
      overAt = Date.now();
      other = await checkRateLimit(keyB, SMALL_LIMIT);
    });

    expect(first.every((d) => d.allowed)).toBe(true);
    const remaining = first.map((d) => (d.allowed ? d.remaining : -1));
    expect(Math.min(...remaining)).toBe(0);
    expect(new Set(remaining).size).toBe(SMALL_LIMIT);

    if (!over || over.allowed) throw new Error(`request ${SMALL_LIMIT + 1} was not denied: ${JSON.stringify(over)}`);
    expect(over.limit).toBe(SMALL_LIMIT);

    // Same org, different key: its own bucket, untouched by key A's flood.
    expect(other).toEqual({ allowed: true, limit: SMALL_LIMIT, remaining: SMALL_LIMIT - 1, bucket: KEY_BUCKET });

    const rows = await counterRows(keyA);
    expect(rows).toHaveLength(1);
    // Denied requests are counted too: the upsert runs before the decision.
    expect(rows[0]?.request_count).toBe(SMALL_LIMIT + 1);

    // retryAfter is the time left in the window that the counter row names.
    const windowEnd = (rows[0] as CounterRow).window_start_ms + 60_000;
    const expectedRetryAfter = Math.max(1, Math.ceil((windowEnd - overAt) / 1000));
    expect(over.retryAfter).toBeGreaterThanOrEqual(1);
    expect(over.retryAfter).toBeLessThanOrEqual(60);
    expect(Math.abs(over.retryAfter - expectedRetryAfter)).toBeLessThanOrEqual(1);
  }, 90_000);

  it("deletes a key's counters with the key (ON DELETE CASCADE)", async () => {
    const { id: doomed } = await createApiKey({ orgId: testOrgId, name: "rate-limit key doomed", scopes: [] });
    await checkRateLimit(doomed, SMALL_LIMIT);
    expect(await counterRows(doomed)).toHaveLength(1);

    await dbAdmin.execute(sql`DELETE FROM api_keys WHERE id = ${doomed}`);

    expect(await counterRows(doomed)).toHaveLength(0);
  });

  it.each([0, 10001])("refuses api_keys.rate_limit_per_minute = %s (range 1 to 10000)", async (bad) => {
    // Drizzle wraps the driver error; the constraint name is on the cause.
    const err = await dbAdmin.execute(sql`UPDATE api_keys SET rate_limit_per_minute = ${bad} WHERE id = ${keyB}`).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(Error);
    expect((err as Error & { cause?: { constraint_name?: string } }).cause?.constraint_name).toBe(
      "api_keys_rate_limit_per_minute_range",
    );
  });

  it("counts a member's bucket and the members ceiling apart from the key's own bucket", async () => {
    const member = memberBucket("20000000-0000-0000-0000-000000000001");
    const buckets = [
      { name: member, limit: SMALL_LIMIT },
      { name: MEMBERS_BUCKET, limit: SMALL_LIMIT * 5 },
    ];
    let overMember: RateLimitDecision | undefined;
    let keyLevel: RateLimitDecision | undefined;

    await inOneWindow([keyA], async () => {
      await Promise.all(Array.from({ length: SMALL_LIMIT }, () => checkRateLimit(keyA, buckets)));
      overMember = await checkRateLimit(keyA, buckets);
      keyLevel = await checkRateLimit(keyA, SMALL_LIMIT);
    });

    expect(overMember).toMatchObject({ allowed: false, limit: SMALL_LIMIT, bucket: member });
    // The member's flood leaves the key's own (anonymous/org-level) bucket alone.
    expect(keyLevel).toEqual({ allowed: true, limit: SMALL_LIMIT, remaining: SMALL_LIMIT - 1, bucket: KEY_BUCKET });

    const counts = Object.fromEntries((await counterRows(keyA)).map((r) => [r.bucket, r.request_count]));
    expect(counts).toEqual({ [member]: SMALL_LIMIT + 1, [MEMBERS_BUCKET]: SMALL_LIMIT + 1, [KEY_BUCKET]: 1 });
  }, 90_000);

  it("lets only postgres and service_role set rate_limit_per_minute (trigger)", async () => {
    // authenticated keeps table-level INSERT/UPDATE on api_keys, gated by super_admin RLS
    // policies. To test the trigger alone, each attempt runs as authenticated in a transaction
    // that adds an allow-all policy, so RLS lets the row through; the transaction always rolls
    // back, so the policy and any change vanish.
    const ROLLBACK = new Error("rollback");
    const asAuthenticated = (statement: ReturnType<typeof sql>) =>
      dbAdmin
        .transaction(async (tx) => {
          await tx.execute(
            sql`CREATE POLICY api_keys_trigger_test ON api_keys FOR ALL TO authenticated USING (true) WITH CHECK (true)`,
          );
          await tx.execute(sql`SET LOCAL ROLE authenticated`);
          await tx.execute(statement);
          throw ROLLBACK;
        })
        .then(
          () => null,
          (e: unknown) => e as Error & { cause?: { code?: string; message?: string } },
        );
    const refusedByTrigger = (err: (Error & { cause?: { code?: string; message?: string } }) | null) => {
      expect(err?.cause?.code).toBe("42501");
      expect(err?.cause?.message).toContain("rate_limit_per_minute can only be set by the service role");
    };

    refusedByTrigger(await asAuthenticated(sql`UPDATE api_keys SET rate_limit_per_minute = 10000 WHERE id = ${keyB}`));
    refusedByTrigger(
      await asAuthenticated(sql`
        INSERT INTO api_keys (org_id, key_hash, name, scopes, rate_limit_per_minute)
        VALUES (${testOrgId}, ${`trigger-test-${Date.now()}`}, 'trigger test', '{}', 5000)
      `),
    );
    // Other columns are not the trigger's business.
    expect(await asAuthenticated(sql`UPDATE api_keys SET name = 'renamed' WHERE id = ${keyB}`)).toBe(ROLLBACK);

    // postgres (dbAdmin) can set it.
    await dbAdmin.execute(sql`UPDATE api_keys SET rate_limit_per_minute = 3000 WHERE id = ${keyB}`);
    await dbAdmin.execute(sql`UPDATE api_keys SET rate_limit_per_minute = NULL WHERE id = ${keyB}`);
  });

  it("returns rate_limit_per_minute from validateApiKey (NULL = default, set = override)", async () => {
    const { rawKey, id } = await createApiKey({ orgId: testOrgId, name: "rate-limit key override", scopes: [] });
    expect((await validateApiKey(rawKey)).rateLimitPerMinute).toBeNull();

    await dbAdmin.execute(sql`UPDATE api_keys SET rate_limit_per_minute = 3000 WHERE id = ${id}`);
    const ctx = await validateApiKey(rawKey);
    expect(ctx.keyId).toBe(id);
    expect(ctx.rateLimitPerMinute).toBe(3000);
  });

  it("schedules the cleanup job, which purges counters older than 2 minutes", async () => {
    const jobs = await dbAdmin.execute<{ schedule: string; command: string }>(sql`
      SELECT schedule, command FROM cron.job WHERE jobname = 'cron-api-key-rate-limits-cleanup'
    `);
    expect(jobs).toEqual([{ schedule: "* * * * *", command: "SELECT public.cron_api_key_rate_limits_cleanup()" }]);

    await dbAdmin.execute(sql`DELETE FROM api_key_rate_limits WHERE key_id = ${keyB}`);
    await dbAdmin.execute(sql`
      INSERT INTO api_key_rate_limits (key_id, bucket, window_start, request_count) VALUES
        (${keyB}, ${KEY_BUCKET}, date_trunc('minute', now()) - interval '5 minutes', 7),
        (${keyB}, ${KEY_BUCKET}, date_trunc('minute', now()), 1)
    `);
    await dbAdmin.execute(sql`SELECT public.cron_api_key_rate_limits_cleanup()`);

    const rows = await counterRows(keyB);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.request_count).toBe(1);
  });

  it("keeps browser roles off api_key_rate_limits (RLS on, no grants)", async () => {
    const rows = await dbAdmin.execute<{ rls: boolean; policies: number; leaks: number }>(sql`
      SELECT c.relrowsecurity AS rls,
             (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies,
             (SELECT count(*)::int FROM (VALUES ('anon'), ('authenticated'), ('rls_client')) AS r(role_name)
               WHERE has_table_privilege(r.role_name, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')) AS leaks
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'api_key_rate_limits'
    `);
    expect(rows[0]).toEqual({ rls: true, policies: 0, leaks: 0 });
  });
});
