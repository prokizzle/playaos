/**
 * Integration test: checkRateLimit ON CONFLICT atomicity (PLA-412).
 *
 * Verifies that 100 concurrent checkRateLimit calls against a real Postgres
 * instance produce exactly request_count = 100 — proving the
 * INSERT ... ON CONFLICT DO UPDATE pattern is truly atomic under concurrency.
 * Unit tests mock dbAdmin.execute and cannot catch a regression to a
 * SELECT-then-UPDATE pattern that would silently lose increments.
 *
 * Requires DATABASE_URL pointing at a local Supabase instance
 * (`supabase start && supabase db reset --local`). Skips cleanly when
 * DATABASE_URL is absent so the regular CI unit-test job is unaffected.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "./client";
import { checkRateLimit } from "./rate-limits";

const hasDb = !!process.env.DATABASE_URL;

// Stable values so the INSERT is idempotent across multiple local runs.
// The slug is derived from the external auth id to avoid a separate unique conflict.
const TEST_EXTERNAL_AUTH_ORG_ID = "org_integration_test_rate_limits_pla412";
const TEST_ORG_SLUG = "org-integration-test-rate-limits-pla412";

describe.skipIf(!hasDb)("checkRateLimit — ON CONFLICT atomicity (integration)", () => {
  let testOrgId: string;

  beforeAll(async () => {
    // ON CONFLICT covers both unique constraints: external auth id (primary lookup)
    // and slug (derived from that id so it never conflicts with real orgs,
    // but a previous failed teardown could leave both columns occupied).
    const rows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (clerk_org_id, name, slug)
      VALUES (
        ${TEST_EXTERNAL_AUTH_ORG_ID},
        'Integration Test — Rate Limits (PLA-412)',
        ${TEST_ORG_SLUG}
      )
      ON CONFLICT (clerk_org_id) DO UPDATE SET name = EXCLUDED.name, slug = EXCLUDED.slug
      RETURNING id
    `);
    testOrgId = rows[0].id;
  });

  afterAll(async () => {
    if (!testOrgId) return;
    await dbAdmin.execute(sql`DELETE FROM rate_limits WHERE org_id = ${testOrgId}`);
    await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${testOrgId}`);
  });

  it("100 concurrent calls produce request_count = 100 (atomicity contract)", async () => {
    // Clear any rate_limits from previous runs for this org so the SUM
    // reflects only this test's increments, not leftover rows from a prior
    // run where teardown was skipped.
    await dbAdmin.execute(sql`DELETE FROM rate_limits WHERE org_id = ${testOrgId}`);

    const calls = Array.from({ length: 100 }, () => checkRateLimit(testOrgId, "camp"));
    const decisions = await Promise.all(calls);

    // camp limit is 600/min; all 100 should be allowed
    expect(decisions.every((d) => d.allowed)).toBe(true);

    // The core assertion: sum across all windows for this org so the result
    // is correct even if calls straddled a minute boundary. A SELECT-then-UPDATE
    // race would lose some increments and produce a total < 100.
    const rows = await dbAdmin.execute<{ total: number }>(sql`
        SELECT COALESCE(SUM(request_count), 0)::int AS total
        FROM rate_limits
        WHERE org_id = ${testOrgId}
      `);
    expect(rows[0]?.total).toBe(100);
  }, 30_000);
});
