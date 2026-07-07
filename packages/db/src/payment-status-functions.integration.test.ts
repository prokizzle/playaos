/**
 * Integration test: get_payment_status / get_amount_owed / get_amount_paid over
 * the negative-amount immutable ledger (PLA-789).
 *
 * These SQL functions were lost in the waffles-admin parity port; recordRefund /
 * recordManualPayment / the trpc payments router all call get_payment_status and
 * fail at runtime without them. This test pins their contract:
 *   - get_amount_owed  = SUM(fee_tiers.amount) over the member's fee assignments
 *   - get_amount_paid  = SUM(dues_payments.total) for the member + ledger year over
 *     succeeded, non-refunded payments (a refund is a negative-total row, so it
 *     nets the total down)
 *   - get_payment_status = unpaid (owed=0 & paid=0) / paid (paid>=owed) /
 *     partial (0<paid<owed) / unpaid (paid<=0)
 *
 * Requires DATABASE_URL pointing at a Supabase instance that has the PLA-789
 * migration applied (`supabase start && supabase db reset`). Skips cleanly when
 * DATABASE_URL is absent so the regular CI unit-test job is unaffected.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "./client";
import { randomUUID } from "node:crypto";

const hasDb = !!process.env.DATABASE_URL;

// 2099 keeps the ledger isolated from any real data and matches the year other
// integration tests use for throwaway rows.
const TEST_YEAR = 2099;
const SUFFIX = "pla789_payment_status";

describe.skipIf(!hasDb)("payment-status ledger functions (integration)", () => {
  let orgId: string;
  let profileId: string;
  let feeTierId: string;
  const refundPaymentIds: string[] = [];

  async function getAmountOwed(): Promise<number | null> {
    const rows = await dbAdmin.execute<{ owed: string | null }>(
      sql`SELECT public.get_amount_owed(${profileId}::uuid, ${TEST_YEAR}::int) AS owed`,
    );
    return rows[0]?.owed == null ? null : Number(rows[0].owed);
  }

  async function getAmountPaid(): Promise<number> {
    const rows = await dbAdmin.execute<{ paid: string }>(
      sql`SELECT public.get_amount_paid(${profileId}::uuid, ${TEST_YEAR}::int) AS paid`,
    );
    return Number(rows[0]?.paid ?? 0);
  }

  async function getPaymentStatus(): Promise<string> {
    const rows = await dbAdmin.execute<{ status: string }>(
      sql`SELECT public.get_payment_status(${profileId}::uuid, ${TEST_YEAR}::int) AS status`,
    );
    const status = rows[0]?.status;
    if (status == null) throw new Error("get_payment_status returned no row");
    return status;
  }

  // Append a ledger entry: a payments row plus the linked dues_payments row that
  // get_amount_paid actually sums (keyed on dp.user_id + dp.year). A positive
  // amount is a payment; a negative amount is a refund entry. Both sit under a
  // 'succeeded' payment with refunded=false, so they net in the signed sum.
  // Returns the payments row id.
  async function appendLedgerRow(amount: number, year = TEST_YEAR): Promise<string> {
    const paymentId = randomUUID();
    await dbAdmin.execute(sql`
      INSERT INTO payments (id, user_id, org_id, amount, payment_status, payment_date)
      VALUES (${paymentId}, ${profileId}, ${orgId}, ${amount}, 'succeeded', ${`${year}-06-01T00:00:00Z`})
    `);
    await dbAdmin.execute(sql`
      INSERT INTO dues_payments (id, payment_id, user_id, org_id, year, description, price, total)
      VALUES (${randomUUID()}, ${paymentId}, ${profileId}, ${orgId}, ${year}, 'ledger test', ${amount}, ${amount})
    `);
    return paymentId;
  }

  beforeAll(async () => {
    // Clearly integration-test-only identifiers, keyed on clerk_org_id (like the
    // rate-limits integration test) so this can never collide with or overwrite a
    // real org in a developer DB.
    const orgRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (clerk_org_id, name, slug)
      VALUES (
        ${`integration_test_${SUFFIX}`},
        'Integration Test — PLA-789 Payment Status',
        ${`integration-test-${SUFFIX.replace(/_/g, "-")}`}
      )
      ON CONFLICT (clerk_org_id) DO UPDATE SET name = EXCLUDED.name, slug = EXCLUDED.slug
      RETURNING id
    `);
    orgId = orgRows[0].id;

    // Clear anything left behind by a prior run whose teardown was skipped, in FK
    // order (payments + fee_assignments → fee_tiers → profiles). The profiles
    // (supabase_user_id, org_id) unique index is partial, so ON CONFLICT can't
    // infer it — pre-delete + plain INSERT is the robust seed.
    await dbAdmin.execute(sql`DELETE FROM payments WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM fee_assignments WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM fee_tiers WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${orgId}`);

    // supabase_user_id is omitted (nullable; FK → auth.users) — these functions
    // key off profiles.id, not the auth link.
    const profileRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO profiles (id, email, referral_code, org_id, first_name, last_name)
      VALUES (
        ${randomUUID()},
        ${`member+${SUFFIX}@example.com`},
        ${`R${SUFFIX.slice(0, 10)}`},
        ${orgId},
        'Pat',
        'Payer'
      )
      RETURNING id
    `);
    profileId = profileRows[0].id;

    // Fee tier of $100 and a base fee assignment → get_amount_owed = 100.
    const feeTierRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO fee_tiers (id, name, display_name, amount, year, org_id)
      VALUES (${randomUUID()}, ${`tier-${SUFFIX}`}, 'PLA-789 Base Tier', 100, ${TEST_YEAR}, ${orgId})
      RETURNING id
    `);
    feeTierId = feeTierRows[0].id;

    await dbAdmin.execute(sql`
      INSERT INTO fee_assignments (id, user_id, year, fee_tier_id, fee_type, org_id)
      VALUES (${randomUUID()}, ${profileId}, ${TEST_YEAR}, ${feeTierId}, 'base', ${orgId})
    `);

    // One full $100 payment → fully paid.
    await appendLedgerRow(100);
  });

  afterAll(async () => {
    if (profileId) {
      await dbAdmin.execute(sql`DELETE FROM payments WHERE user_id = ${profileId} AND org_id = ${orgId}`);
      await dbAdmin.execute(sql`DELETE FROM fee_assignments WHERE user_id = ${profileId}`);
    }
    if (feeTierId) await dbAdmin.execute(sql`DELETE FROM fee_tiers WHERE id = ${feeTierId}`);
    if (profileId) await dbAdmin.execute(sql`DELETE FROM profiles WHERE id = ${profileId}`);
    if (orgId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
  });

  it("get_amount_owed sums the member's assigned fee-tier amounts", async () => {
    expect(await getAmountOwed()).toBe(100);
  });

  it("a full payment with no refund reads as 'paid'", async () => {
    expect(await getAmountPaid()).toBe(100);
    expect(await getPaymentStatus()).toBe("paid");
  });

  it("a partial refund nets the ledger down and reads as 'partial'", async () => {
    refundPaymentIds.push(await appendLedgerRow(-40));
    expect(await getAmountPaid()).toBe(60);
    expect(await getPaymentStatus()).toBe("partial");
  });

  it("refunding the remaining balance reads as 'unpaid'", async () => {
    refundPaymentIds.push(await appendLedgerRow(-60));
    expect(await getAmountPaid()).toBe(0);
    expect(await getPaymentStatus()).toBe("unpaid");
  });

  it("a payment from a different ledger year is excluded from the year's paid total", async () => {
    // dues_payments.year, not the calendar year of payment_date, is the filter.
    const otherYearId = await appendLedgerRow(500, TEST_YEAR - 1);
    try {
      // Net for TEST_YEAR is still 0 (100 - 40 - 60); the prior-year $500 is ignored.
      expect(await getAmountPaid()).toBe(0);
      expect(await getPaymentStatus()).toBe("unpaid");
    } finally {
      // Deleting the payment cascades to its dues_payments row.
      await dbAdmin.execute(sql`DELETE FROM payments WHERE id = ${otherYearId}`);
    }
  });

  it("an unknown member with no payments and no fee assignment reads as 'unpaid'", async () => {
    // Exercises the NULL-owed path: SUM over an empty fee_assignments set is NULL,
    // coalesced to 0, with zero paid → owed=0 AND paid=0 → 'unpaid'.
    const ghost = randomUUID();
    const rows = await dbAdmin.execute<{ status: string }>(
      sql`SELECT public.get_payment_status(${ghost}::uuid, ${TEST_YEAR}::int) AS status`,
    );
    expect(rows[0]?.status).toBe("unpaid");
  });

  // Keep last: this mutates the seeded profile (drops its fee assignment).
  it("a positive payment with no fee assignment (owed=0) reads as 'paid'", async () => {
    await dbAdmin.execute(sql`DELETE FROM fee_assignments WHERE user_id = ${profileId}`);
    await appendLedgerRow(100); // net paid for the year is now 100, owed is now 0
    expect(await getAmountOwed()).toBeNull(); // SUM over no fee assignments
    expect(await getPaymentStatus()).toBe("paid");
  });
});
