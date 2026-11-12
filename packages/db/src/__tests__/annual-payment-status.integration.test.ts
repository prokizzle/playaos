// @vitest-environment node

/**
 * Runtime check for the year-parameterized payment reads (getAnnualPaymentStatus,
 * getAnnualMemberDuesStatus).
 *
 * user_payment_status and member_dues_status pin every row to the org's latest active camp year,
 * so a past year read through them comes back empty. These queries take the year instead. Two
 * things only Postgres can show: a non-active year returns that year's ledger, and for the active
 * year the queries return exactly what the views return.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  countAnnualUnpaidBaseDues,
  getAnnualMemberDuesStatus,
  getAnnualPaymentStatus,
  listAnnualMemberDuesStatus,
} from "../queries/payments";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_QUERY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_QUERY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const PAST = 2036;
const ACTIVE = 2037;
const ids = {
  org: randomUUID(),
  member: randomUUID(),
  pending: randomUUID(),
  pastTier: randomUUID(),
  activeTier: randomUUID(),
  pastPayment: randomUUID(),
  activePayment: randomUUID(),
};

describe.skipIf(!client)("annual payment status for an explicit year (integration)", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Annual payment status', ${`annual-status-${ids.org}`})`;
      await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES
        (${ids.org}, ${PAST}, 'finalized'),
        (${ids.org}, ${ACTIVE}, 'active')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active'),
        (${ids.pending}, ${ids.org}, ${ids.pending.slice(0, 12)}, 'member', 'pending')`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, name, display_name, amount, year) VALUES
        (${ids.pastTier}, ${ids.org}, 'base_dues', 'Past dues', 300, ${PAST}),
        (${ids.activeTier}, ${ids.org}, 'base_dues', 'Active dues', 500, ${ACTIVE})`;
      await tx`INSERT INTO public.fee_assignments (org_id, user_id, year, fee_tier_id, fee_type) VALUES
        (${ids.org}, ${ids.member}, ${PAST}, ${ids.pastTier}, 'base'),
        (${ids.org}, ${ids.member}, ${ACTIVE}, ${ids.activeTier}, 'base')`;
      await tx`INSERT INTO public.payments (id, org_id, user_id, amount, payment_status, payment_date, payment_method) VALUES
        (${ids.pastPayment}, ${ids.org}, ${ids.member}, 300, 'succeeded', '2036-04-01T12:00:00Z', 'card'),
        (${ids.activePayment}, ${ids.org}, ${ids.member}, 200, 'succeeded', '2037-04-01T12:00:00Z', 'card')`;
      await tx`INSERT INTO public.dues_payments (org_id, payment_id, user_id, description, price, total, dues_type, year) VALUES
        (${ids.org}, ${ids.pastPayment}, ${ids.member}, 'Past dues', 300, 300, 'base_dues', ${PAST}),
        (${ids.org}, ${ids.activePayment}, ${ids.member}, 'Active dues', 200, 200, 'base_dues', ${ACTIVE})`;
      await tx`INSERT INTO public.shelters (org_id, shelter_type, year, name, owner_user_id, rv_amperage)
        VALUES (${ids.org}, 'rv', ${PAST}, 'Past RV', ${ids.member}, 30)`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.shelters WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_tiers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("returns a past year's balances, which the active-year view cannot", async () => {
    const rows = await getAnnualPaymentStatus(ids.org, PAST);
    const member = rows.find((row) => row.userId === ids.member);
    expect(member).toMatchObject({
      amountOwed: "300.00",
      amountPaid: "300.00",
      balance: "0.00",
      paymentStatus: "paid",
    });
    expect(rows.map((row) => row.userId).sort()).toEqual([ids.member, ids.pending].sort());
  });

  it("matches user_payment_status for the active year", async () => {
    if (!client) throw new Error("unreachable");
    const view = await client`
      SELECT user_id::text AS "userId", amount_owed::text AS "amountOwed", amount_paid::text AS "amountPaid",
        balance::text AS balance, payment_status AS "paymentStatus"
      FROM public.user_payment_status WHERE org_id = ${ids.org} ORDER BY user_id`;
    const rows = await getAnnualPaymentStatus(ids.org, ACTIVE);
    expect(rows.map((row) => ({ ...row }))).toEqual(view.map((row) => ({ ...row })));
    expect(rows.find((row) => row.userId === ids.member)?.paymentStatus).toBe("partial");
  });

  it("returns a past year's dues and RV shelter for an eligible member", async () => {
    await expect(getAnnualMemberDuesStatus(ids.org, ids.member, PAST)).resolves.toMatchObject({
      year: PAST,
      hasPaidBaseDues: true,
      hasPaidRvDues: false,
      rvType: null,
      totalPaid: "300.00",
      ownsRvShelter: true,
      rvAmperage: 30,
    });
  });

  it("matches member_dues_status for the active year", async () => {
    if (!client) throw new Error("unreachable");
    const [view] = await client`
      SELECT has_paid_base_dues AS "hasPaidBaseDues", has_paid_rv_dues AS "hasPaidRvDues", rv_type AS "rvType",
        total_paid::text AS "totalPaid", owns_rv_shelter AS "ownsRvShelter", rv_amperage AS "rvAmperage"
      FROM public.member_dues_status WHERE org_id = ${ids.org} AND user_id = ${ids.member}`;
    await expect(getAnnualMemberDuesStatus(ids.org, ids.member, ACTIVE)).resolves.toMatchObject({ ...view });
  });

  it("lists every member_dues_status row, column for column, for the active year (playa-0i3qp.11.123)", async () => {
    if (!client) throw new Error("unreachable");
    const view = await client`
      SELECT user_id AS "userId", name, email::text AS email, member_status AS "memberStatus", org_id AS "orgId",
        year, has_paid_base_dues AS "hasPaidBaseDues", has_paid_rv_dues AS "hasPaidRvDues", rv_type AS "rvType",
        total_paid::text AS "totalPaid", total_donations::text AS "totalDonations",
        owns_rv_shelter AS "ownsRvShelter", rv_amperage AS "rvAmperage",
        attendance_response AS "attendanceResponse", has_logged_in AS "hasLoggedIn"
      FROM public.member_dues_status WHERE org_id = ${ids.org} ORDER BY name, user_id`;
    const rows = await listAnnualMemberDuesStatus(ids.org, ACTIVE);
    expect(rows.map((row) => ({ ...row, email: row.email === null ? null : String(row.email) }))).toEqual(
      view.map((row) => ({ ...row })),
    );
  });

  it("lists a past year's rows, which the view pins away (playa-0i3qp.11.123)", async () => {
    if (!client) throw new Error("unreachable");
    const [pinned] = await client`
      SELECT count(*)::int AS n FROM public.member_dues_status WHERE org_id = ${ids.org} AND year = ${PAST}`;
    expect(pinned?.n).toBe(0);
    const rows = await listAnnualMemberDuesStatus(ids.org, PAST);
    expect(rows.find((row) => row.userId === ids.member)).toMatchObject({ year: PAST, hasPaidBaseDues: true });
    expect(rows.some((row) => row.userId === ids.pending)).toBe(false);
  });

  it("counts the list's members without base dues, for any year", async () => {
    if (!client) throw new Error("unreachable");
    // An admin with no dues lines has a row and is unpaid in both years; the member paid both.
    const admin = randomUUID();
    await client`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
      VALUES (${admin}, ${ids.org}, ${admin.slice(0, 12)}, 'admin', 'pending')`;
    try {
      for (const year of [PAST, ACTIVE]) {
        const rows = await listAnnualMemberDuesStatus(ids.org, year);
        const unpaid = rows.filter((row) => !row.hasPaidBaseDues).length;
        expect(unpaid).toBe(1);
        await expect(countAnnualUnpaidBaseDues(ids.org, year)).resolves.toBe(unpaid);
      }
    } finally {
      await client`DELETE FROM public.profiles WHERE id = ${admin}`;
    }
  });

  it("returns no row for a member the view would leave out", async () => {
    await expect(getAnnualMemberDuesStatus(ids.org, ids.pending, PAST)).resolves.toBeUndefined();
  });
});
