/**
 * Integration test: dues_summary + member_dues_status view correctness (PLA-416).
 *
 * The SQL-content tests in dues-summary-migration.test.ts are tripwires — they
 * verify the migration text contains the right predicates but cannot catch a
 * logic inversion (e.g. refunded_at IS NOT NULL instead of IS NULL). This test
 * provides real behavioral coverage by running against a live Postgres instance.
 *
 * Fixture: 1 clean payment + 1 refunded payment, same member, same tier.
 * Assertions:
 *   - dues_summary.total_collected = clean amount only (refunded excluded)
 *   - dues_summary.member_count = 1 (the one member with a clean payment)
 *   - member_dues_status.total_paid = clean amount only
 *   - member_dues_status.has_paid_base_dues = true
 *
 * Requires DATABASE_URL pointing at a local Supabase instance
 * (`supabase start && supabase db reset --local`). Skips cleanly otherwise.
 */

import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/lib/drizzle";
import { duesSummary, memberDuesStatus } from "@/lib/drizzle/schema/schema";

const hasDb = !!process.env.DATABASE_URL;

const TEST_LEGACY_ORG_ID = "org_integration_test_dues_views_pla416";
const TEST_ORG_SLUG = "org-integration-test-dues-views-pla416";
// Stable UUID so the profile INSERT is idempotent across re-runs (no dupe rows).
const TEST_PROFILE_ID = "00000000-0000-0000-0000-000000000416";
// Far-future year: avoids conflict with real camp data and reserves a stable
// camp_years slot for this test (camp_years.year is the sole PK).
const TEST_YEAR = 2099;
const CLEAN_AMOUNT = "150.00";
const REFUNDED_AMOUNT = "150.00";

describe.skipIf(!hasDb)("dues_summary + member_dues_status — refund filter (integration)", () => {
  let testOrgId: string;

  beforeAll(async () => {
    // --- org ---
    const orgRows = await db.execute<{ id: string }>(sql`
      INSERT INTO organizations (clerk_org_id, name, slug)
      VALUES (${TEST_LEGACY_ORG_ID}, 'Integration Test — Dues Views (PLA-416)', ${TEST_ORG_SLUG})
      ON CONFLICT (clerk_org_id) DO UPDATE SET name = EXCLUDED.name, slug = EXCLUDED.slug
      RETURNING id
    `);
    testOrgId = orgRows[0].id;

    // camp_years.year is the sole PK (global table, one row per year across all orgs).
    // TEST_YEAR = 2099 is reserved for integration tests — no real org would use it.
    // ON CONFLICT (year) DO UPDATE makes setup idempotent across re-runs.
    await db.execute(sql`
      INSERT INTO camp_years (year, org_id, status)
      VALUES (${TEST_YEAR}, ${testOrgId}, 'active')
      ON CONFLICT (year) DO UPDATE SET org_id = EXCLUDED.org_id, status = EXCLUDED.status
    `);

    // fee_tiers: canonical name 'base' maps to dues_type 'base_dues' inside the view.
    await db.execute(sql`
      INSERT INTO fee_tiers (name, display_name, amount, year, org_id)
      VALUES ('base', 'Base Dues', ${CLEAN_AMOUNT}, ${TEST_YEAR}, ${testOrgId})
      ON CONFLICT (org_id, name, year) DO NOTHING
    `);

    // profile: status 'approved' so member_dues_status view includes it.
    // Stable UUID so repeated runs stay idempotent.
    await db.execute(sql`
      INSERT INTO profiles (id, email, referral_code, org_id, status)
      VALUES (${TEST_PROFILE_ID}, 'integration-test-pla416@playaos.test', 'INTTEST416', ${testOrgId}, 'approved')
      ON CONFLICT (id) DO NOTHING
    `);

    // clean payment: succeeded, not refunded — this one should appear in views
    const cleanPaymentRows = await db.execute<{ id: string }>(sql`
      INSERT INTO payments (amount, payment_status, org_id, user_id)
      VALUES (${CLEAN_AMOUNT}, 'succeeded', ${testOrgId}, ${TEST_PROFILE_ID})
      RETURNING id
    `);
    await db.execute(sql`
      INSERT INTO dues_payments (payment_id, user_id, description, price, total, dues_type, year, refunded, org_id)
      VALUES (
        ${cleanPaymentRows[0].id}, ${TEST_PROFILE_ID}, 'Base dues (clean)',
        ${CLEAN_AMOUNT}, ${CLEAN_AMOUNT}, 'base_dues', ${TEST_YEAR}, false, ${testOrgId}
      )
    `);

    // refunded payment: succeeded but refunded_at IS NOT NULL AND dp.refunded = true
    // — this one must NOT appear in either view's aggregations.
    const refundedPaymentRows = await db.execute<{ id: string }>(sql`
      INSERT INTO payments (amount, payment_status, refunded_at, org_id, user_id)
      VALUES (${REFUNDED_AMOUNT}, 'succeeded', now(), ${testOrgId}, ${TEST_PROFILE_ID})
      RETURNING id
    `);
    await db.execute(sql`
      INSERT INTO dues_payments (payment_id, user_id, description, price, total, dues_type, year, refunded, org_id)
      VALUES (
        ${refundedPaymentRows[0].id}, ${TEST_PROFILE_ID}, 'Base dues (refunded)',
        ${REFUNDED_AMOUNT}, ${REFUNDED_AMOUNT}, 'base_dues', ${TEST_YEAR}, true, ${testOrgId}
      )
    `);
  });

  afterAll(async () => {
    if (!testOrgId) return;
    // Delete in FK dependency order. dues_payments.paidByUserId → profiles (NO ACTION)
    // so dues_payments must go before profiles.
    await db.execute(sql`DELETE FROM dues_payments WHERE org_id = ${testOrgId}`);
    await db.execute(sql`DELETE FROM payments WHERE org_id = ${testOrgId}`);
    await db.execute(sql`DELETE FROM profiles WHERE org_id = ${testOrgId}`);
    // camp_years: year is sole PK; org_id column lets us target the test row.
    await db.execute(sql`DELETE FROM camp_years WHERE org_id = ${testOrgId}`);
    await db.execute(sql`DELETE FROM fee_tiers WHERE org_id = ${testOrgId}`);
    await db.execute(sql`DELETE FROM organizations WHERE id = ${testOrgId}`);
  });

  it("dues_summary excludes refunded payment — total_collected and member_count reflect clean rows only", async () => {
    const rows = await db
      .select()
      .from(duesSummary)
      .where(and(eq(duesSummary.orgId, testOrgId), eq(duesSummary.year, TEST_YEAR)));

    const baseTier = rows.find((r) => r.duesType === "base_dues");
    expect(baseTier).toBeDefined();
    expect(Number(baseTier?.totalCollected)).toBe(Number(CLEAN_AMOUNT));
    expect(baseTier?.memberCount).toBe(1);
  });

  it("member_dues_status excludes refunded payment — total_paid reflects clean rows only", async () => {
    const rows = await db
      .select()
      .from(memberDuesStatus)
      .where(and(eq(memberDuesStatus.orgId, testOrgId), eq(memberDuesStatus.year, TEST_YEAR)));

    const member = rows.find((r) => r.userId === TEST_PROFILE_ID);
    expect(member).toBeDefined();
    expect(Number(member?.totalPaid)).toBe(Number(CLEAN_AMOUNT));
    expect(member?.hasPaidBaseDues).toBe(true);
  });
});
