/**
 * Integration test: public.daily_headcount / public.kitchen_ingredient_needs (PLA-1064).
 *
 * Pins two fixes that only show up against a real Postgres view:
 *   - dietary_restrictions CASE WHEN clauses match the underscored keys the profile
 *     form actually writes (gluten_free/dairy_free/nut_allergy), not the old
 *     hyphenated ones — those three columns were 0 in production before this fix.
 *   - projected_present distributes the org's attending-but-unknown-dates population
 *     across the known population's own daily presence ratio, and
 *     kitchen_ingredient_needs.quantity_needed sizes off projected_present.
 *
 * Requires DATABASE_URL pointing at a Supabase instance with this PLA-1064 migration
 * applied. Skips cleanly when DATABASE_URL is absent so the regular CI unit-test job
 * is unaffected.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "./client";
import { withLegacyAnnualSeed } from "./testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

const hasDb = !!process.env.DATABASE_URL;

// Far-future year keeps this isolated from any real camp data.
const TEST_YEAR = 2098;
const SUFFIX = "pla1064_daily_headcount";

describe.skipIf(!hasDb)("daily_headcount / kitchen_ingredient_needs views (integration)", () => {
  let orgId: string;
  const profileIds: string[] = [];

  beforeAll(async () => {
    // Per-run unique slug (not a fixed one + ON CONFLICT) so this can never collide with
    // or clobber an unrelated org's row in a shared/dev database.
    const orgRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES ('Integration Test — PLA-1064 Daily Headcount', ${`integration-test-${SUFFIX.replace(/_/g, "-")}-${randomUUID()}`})
      RETURNING id
    `);
    orgId = orgRows[0].id;

    await withLegacyAnnualSeed(dbAdmin, (tx) =>
      tx.execute(sql`
      INSERT INTO camp_years (org_id, year, status)
      VALUES (${orgId}, ${TEST_YEAR}, 'active')
    `),
    );

    // Three "known" attending members, present every day of TEST_YEAR (so any
    // date_value the view generates falls inside their stay) — one per dietary
    // column under test, plus one with a non-blank other_allergies.
    const known = [
      { dietary: ["gluten_free", "vegan"], other: null },
      { dietary: ["dairy_free"], other: null },
      { dietary: [], other: "shellfish, walnuts" },
    ];
    for (const m of known) {
      const dietaryLiteral = `{${m.dietary.join(",")}}`;
      const [{ id }] = await dbAdmin.execute<{ id: string }>(sql`
        INSERT INTO profiles (id, email, referral_code, org_id, first_name, last_name, role, dietary_restrictions, other_allergies)
        VALUES (
          ${randomUUID()}, ${`known-${randomUUID()}@example.com`}, ${`R${randomUUID().slice(0, 8)}`},
          ${orgId}, 'Known', 'Attendee', 'member', ${dietaryLiteral}::text[], ${m.other}
        )
        RETURNING id
      `);
      profileIds.push(id);
      await withLegacyAnnualSeed(dbAdmin, (tx) =>
        tx.execute(sql`
        INSERT INTO member_camp_years (user_id, org_id, year, attendance_response, arrival_date, departure_date)
        VALUES (${id}, ${orgId}, ${TEST_YEAR}, 'attending', ${`${TEST_YEAR}-01-01`}, ${`${TEST_YEAR}-12-31`})
      `),
      );
    }

    // One "unknown" attending member — no travel dates, previously excluded from
    // the census entirely rather than counted.
    const [{ id: unknownId }] = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO profiles (id, email, referral_code, org_id, first_name, last_name, role)
      VALUES (${randomUUID()}, ${`unknown-${randomUUID()}@example.com`}, ${`R${randomUUID().slice(0, 8)}`}, ${orgId}, 'Unknown', 'Dates', 'member')
      RETURNING id
    `);
    profileIds.push(unknownId);
    await withLegacyAnnualSeed(dbAdmin, (tx) =>
      tx.execute(sql`
      INSERT INTO member_camp_years (user_id, org_id, year, attendance_response)
      VALUES (${unknownId}, ${orgId}, ${TEST_YEAR}, 'attending')
    `),
    );
  });

  afterAll(async () => {
    if (orgId) {
      await withLegacyAnnualSeed(dbAdmin, (tx) =>
        tx.execute(sql`DELETE FROM member_camp_years WHERE org_id = ${orgId}`),
      );
      await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${orgId}`);
      await withLegacyAnnualSeed(dbAdmin, (tx) => tx.execute(sql`DELETE FROM camp_years WHERE org_id = ${orgId}`));
      await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
    }
  });

  it("matches dietary_restrictions by the underscored keys the profile form writes", async () => {
    const rows = await dbAdmin.execute<{
      total_present: number;
      gluten_free: number;
      dairy_free: number;
      nut_allergies: number;
      other_restrictions: number;
      unknown_dates: number;
      projected_present: number;
    }>(sql`SELECT * FROM public.daily_headcount WHERE org_id = ${orgId} LIMIT 1`);

    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(Number(row.total_present)).toBe(3);
    expect(Number(row.gluten_free)).toBe(1);
    expect(Number(row.dairy_free)).toBe(1);
    expect(Number(row.nut_allergies)).toBe(0);
    expect(Number(row.other_restrictions)).toBe(1);
  });

  it("distributes the unknown-dates population across the known population's presence ratio", async () => {
    const rows = await dbAdmin.execute<{ unknown_dates: number; projected_present: number }>(
      sql`SELECT unknown_dates, projected_present FROM public.daily_headcount WHERE org_id = ${orgId} LIMIT 1`,
    );

    const row = rows[0];
    // 3 known attending members (all present every day) + 1 unknown-dates member.
    // ratio = 3 present / 3 known = 1 → projected = 3 + round(1 * 1) = 4.
    expect(Number(row.unknown_dates)).toBe(1);
    expect(Number(row.projected_present)).toBe(4);
  });

  it("kitchen_ingredient_needs sizes quantity_needed off projected_present, not total_present", async () => {
    // Pick an actual date_value daily_headcount generated (event-bounds-derived, not a
    // hardcoded guess) so the LEFT JOIN in kitchen_ingredient_needs actually matches.
    const [{ date_value: menuDate }] = await dbAdmin.execute<{ date_value: string }>(
      sql`SELECT date_value FROM public.daily_headcount WHERE org_id = ${orgId} LIMIT 1`,
    );

    await dbAdmin.execute(sql`DELETE FROM menu_items WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`
      INSERT INTO menu_items (org_id, name, meal_type, date, year, per_capita_quantity)
      VALUES (${orgId}, 'Test Entree', 'dinner', ${menuDate}, ${TEST_YEAR}, 2)
    `);

    const rows = await dbAdmin.execute<{ headcount: number; quantity_needed: number }>(
      sql`SELECT headcount, quantity_needed FROM public.kitchen_ingredient_needs WHERE org_id = ${orgId} LIMIT 1`,
    );

    expect(rows).toHaveLength(1);
    // headcount stays the confirmed-only census (total_present = 3); quantity_needed
    // scales off projected_present (4) * per_capita_quantity (2) = 8, not 3 * 2 = 6.
    expect(Number(rows[0].headcount)).toBe(3);
    expect(Number(rows[0].quantity_needed)).toBe(8);

    await dbAdmin.execute(sql`DELETE FROM menu_items WHERE org_id = ${orgId}`);
  });
});
