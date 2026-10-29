/**
 * Integration test: unlimited checkRateLimit requests leave no counters.
 *
 * All plans are unlimited. Verify concurrent requests remain allowed without
 * creating counter rows in the actual database; do not assert the retired
 * 600/min camp policy or force an unreachable finite-limit branch.
 *
 * Requires REQUIRE_RLS_TESTS and DATABASE_URL pointing at an isolated local Supabase instance
 * (`supabase start && supabase db reset --local`). Skips cleanly when
 * DATABASE_URL is absent so the regular CI unit-test job is unaffected.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "./client";
import { checkRateLimit } from "./rate-limits";

const hasDb = !!process.env.DATABASE_URL && !!process.env.REQUIRE_RLS_TESTS;

// Stable slug so the INSERT is idempotent across multiple local runs.
const TEST_ORG_SLUG = "org-integration-test-rate-limits-pla412";

describe.skipIf(!hasDb)("checkRateLimit — unlimited plans (integration)", () => {
  let testOrgId: string;

  beforeAll(async () => {
    // Seed a dedicated test org, keyed by its unique slug (chosen so it never
    // collides with a real org). ON CONFLICT (slug) makes re-runs idempotent even
    // if a previous teardown failed.
    const rows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES (
        'Integration Test — Rate Limits (PLA-412)',
        ${TEST_ORG_SLUG}
      )
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    testOrgId = rows[0].id;
  });

  afterAll(async () => {
    if (!testOrgId) return;
    await dbAdmin.execute(sql`DELETE FROM rate_limits WHERE org_id = ${testOrgId}`);
    await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${testOrgId}`);
  });

  it("100 concurrent unlimited requests remain allowed without creating counters", async () => {
    // Clear any rate_limits from previous runs for this org so the SUM
    // reflects only this test's increments, not leftover rows from a prior
    // run where teardown was skipped.
    await dbAdmin.execute(sql`DELETE FROM rate_limits WHERE org_id = ${testOrgId}`);

    const calls = Array.from({ length: 100 }, () => checkRateLimit(testOrgId, "camp"));
    const decisions = await Promise.all(calls);

    expect(decisions.every((decision) => decision.allowed && decision.limit === null)).toBe(true);

    // Unlimited requests should not populate any fixed-window counters.
    const rows = await dbAdmin.execute<{ total: number }>(sql`
        SELECT COALESCE(SUM(request_count), 0)::int AS total
        FROM rate_limits
        WHERE org_id = ${testOrgId}
      `);
    expect(rows[0]?.total).toBe(0);
  }, 30_000);
});
