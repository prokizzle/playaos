/**
 * Runtime check for 20261111210000_annual_dues_views_exclude_events (playa-0i3qp.11.103,
 * playa-0i3qp.11.99).
 *
 * ADR-132's annual ledger is event_id IS NULL. Two events of one year each have a base_dues tier,
 * and the year also has an annual base_dues tier. Before the migration, dues_summary joined every
 * same-year base_dues line to each tier, so each event tier summed both events' lines and the
 * annual ones; member_dues_status counted event lines as annual payments. Now the annual views
 * count annual rows only, event_dues_summary keeps each event's own lines, and the CREATE OR
 * REPLACE left the views' options and grants as they were.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { getAnnualMemberDuesStatus } from "../queries/payments";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;
const YEAR = 2044;
const VIEWS = ["dues_summary", "member_dues_status"] as const;
const BROWSER_ROLES = ["anon", "authenticated", "rls_client"] as const;

describe.skipIf(!hasRls)("annual dues views exclude event rows (integration)", () => {
  const orgId = randomUUID();
  const burn = randomUUID();
  const weekend = randomUUID();
  const annualMember = randomUUID();
  const eventOnlyMember = randomUUID();

  async function line(userId: string, eventId: string | null, duesType: string, total: number) {
    const paymentId = randomUUID();
    await dbAdmin.execute(sql`
      INSERT INTO payments (id, org_id, user_id, amount, payment_status, payment_method)
      VALUES (${paymentId}, ${orgId}, ${userId}, ${total}, 'succeeded', 'manual')
    `);
    await dbAdmin.execute(sql`
      INSERT INTO dues_payments (org_id, payment_id, user_id, description, price, total, dues_type, year, event_id)
      VALUES (${orgId}, ${paymentId}, ${userId}, ${duesType}, ${total}, ${total}, ${duesType}::dues_type, ${YEAR}, ${eventId})
    `);
  }

  beforeAll(async () => {
    await dbAdmin.execute(sql`
      INSERT INTO organizations (id, name, slug) VALUES (${orgId}, 'Annual dues views', ${`annual-dues-views-${orgId}`})
    `);
    await withLegacyAnnualSeed(dbAdmin, (tx) =>
      tx.execute(sql`INSERT INTO camp_years (org_id, year, status) VALUES (${orgId}, ${YEAR}, 'active')`),
    );
    await dbAdmin.execute(sql`
      INSERT INTO events (id, org_id, slug, name, start_date) VALUES
        (${burn}, ${orgId}, ${`burn-${burn}`}, 'Burn', ${`${YEAR}-08-30`}),
        (${weekend}, ${orgId}, ${`weekend-${weekend}`}, 'Work weekend', ${`${YEAR}-05-10`})
    `);
    await dbAdmin.execute(sql`
      INSERT INTO fee_tiers (org_id, event_id, year, name, display_name, amount) VALUES
        (${orgId}, NULL, ${YEAR}, 'base_dues', 'Annual base', 100),
        (${orgId}, ${burn}, ${YEAR}, 'base_dues', 'Burn base', 300),
        (${orgId}, ${weekend}, ${YEAR}, 'base_dues', 'Weekend base', 50)
    `);
    for (const [id, name] of [
      [annualMember, "Annual"],
      [eventOnlyMember, "Event only"],
    ] as const) {
      await dbAdmin.execute(sql`
        INSERT INTO profiles (id, org_id, referral_code, role, status, first_name, last_name)
        VALUES (${id}, ${orgId}, ${id.slice(0, 12)}, 'member', 'active', ${name}, 'Test')
      `);
    }
    await line(annualMember, null, "base_dues", 100);
    await line(annualMember, null, "donation", 5);
    await line(annualMember, burn, "base_dues", 300);
    await line(eventOnlyMember, burn, "base_dues", 300);
    await line(eventOnlyMember, weekend, "base_dues", 50);
    await line(eventOnlyMember, weekend, "donation", 20);
  });

  afterAll(async () => {
    await dbAdmin.execute(sql`DELETE FROM dues_payments WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM payments WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM fee_tiers WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM events WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${orgId}`);
    await withLegacyAnnualSeed(dbAdmin, (tx) => tx.execute(sql`DELETE FROM camp_years WHERE org_id = ${orgId}`));
    await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
  });

  it("dues_summary has only the annual tier and the annual lines", async () => {
    const rows = await dbAdmin.execute<{
      dues_type: string;
      display_name: string;
      total: number;
      payments: number;
    }>(sql`
      SELECT dues_type, display_name, total_collected::float8 AS total, payment_count::int AS payments
      FROM public.dues_summary WHERE org_id = ${orgId} AND year = ${YEAR}
      ORDER BY dues_type
    `);
    expect([...rows]).toEqual([
      { dues_type: "base_dues", display_name: "Annual base", total: 100, payments: 1 },
      { dues_type: "donation", display_name: "Donations", total: 5, payments: 1 },
    ]);
  });

  it("event_dues_summary keeps each event's own lines, with no double count", async () => {
    const rows = await dbAdmin.execute<{ event_id: string; dues_type: string; total: number }>(sql`
      SELECT event_id, dues_type, total_collected::float8 AS total
      FROM public.event_dues_summary WHERE org_id = ${orgId} AND dues_type = 'base_dues'
    `);
    const byEvent = Object.fromEntries([...rows].map((row) => [row.event_id, row.total]));
    expect(byEvent).toEqual({ [burn]: 600, [weekend]: 50 });
  });

  it("member_dues_status counts annual lines only", async () => {
    const rows = await dbAdmin.execute<{ user_id: string; paid: boolean; total_paid: number; donations: number }>(sql`
      SELECT user_id, has_paid_base_dues AS paid, total_paid::float8 AS total_paid, total_donations::float8 AS donations
      FROM public.member_dues_status WHERE org_id = ${orgId}
    `);
    const byUser = Object.fromEntries([...rows].map(({ user_id, ...rest }) => [user_id, rest]));
    expect(byUser).toEqual({
      [annualMember]: { paid: true, total_paid: 100, donations: 5 },
      [eventOnlyMember]: { paid: false, total_paid: 0, donations: 0 },
    });
  });

  it("getAnnualMemberDuesStatus agrees with the view", async () => {
    await expect(getAnnualMemberDuesStatus(orgId, annualMember, YEAR)).resolves.toMatchObject({
      hasPaidBaseDues: true,
    });
    await expect(getAnnualMemberDuesStatus(orgId, eventOnlyMember, YEAR)).resolves.toMatchObject({
      hasPaidBaseDues: false,
    });
  });

  it("both views stay security_invoker after the replace", async () => {
    const rows = await dbAdmin.execute<{ relname: string; invoker: boolean }>(sql`
      SELECT c.relname, coalesce(c.reloptions @> ARRAY['security_invoker=true'], false) AS invoker
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname IN ('dues_summary', 'member_dues_status')
      ORDER BY c.relname
    `);
    expect([...rows]).toEqual(VIEWS.map((relname) => ({ relname, invoker: true })));
  });

  it("the replace granted no browser role any privilege on either view", async () => {
    const rows = await dbAdmin.execute<{ relname: string; grantee: string; privilege_type: string }>(sql`
      SELECT table_name AS relname, grantee, privilege_type
      FROM information_schema.role_table_grants
      WHERE table_schema = 'public'
        AND table_name IN ('dues_summary', 'member_dues_status')
        AND grantee IN ('anon', 'authenticated', 'rls_client')
    `);
    expect([...rows]).toEqual([]);
    for (const view of VIEWS) {
      for (const role of BROWSER_ROLES) {
        const [row] = await dbAdmin.execute<{ can: boolean }>(
          sql`SELECT has_table_privilege(${role}, ${`public.${view}`}, 'SELECT') AS can`,
        );
        expect(row?.can, `${role} on ${view}`).toBe(false);
      }
    }
  });
});
