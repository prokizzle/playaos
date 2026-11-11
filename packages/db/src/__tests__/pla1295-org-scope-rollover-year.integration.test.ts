/**
 * PLA-1295 — runtime check that the rollover clone is org-scoped, idempotent and
 * leap-day safe. The clone lives in rollover_year_into_event since the rollover_year wrapper
 * was dropped (playa-0i3qp.11.5.10 merge 2); the camp-year lifecycle calls it flagged, so this
 * calls it the same way, with no event (an event id only changes which event the dates join).
 *
 * The RPC is SECURITY DEFINER and clones camp config rows (vendors, inventory,
 * important dates) from one year into the next. It read and wrote every table
 * with no org predicate — `camp_years` alone is composite-PK (year, org_id) — so
 * a single camp's rollover could read or write another camp's rows. No text
 * assertion can prove the scoping, the no-op-on-rerun, or the Feb-29 clamp; only
 * evaluating two seeded camps does.
 *
 * Everything runs in one transaction that is always rolled back. Runs only under
 * `pnpm test:rls`, which sets REQUIRE_RLS_TESTS and points DATABASE_URL at the
 * local stack — a plain `pnpm test` must not run it against whatever DB URL
 * happens to be in the environment.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";

const databaseUrl = process.env.DATABASE_URL;
const hasDb = !!databaseUrl;
const requireRlsTests = !!process.env.REQUIRE_RLS_TESTS;

if (requireRlsTests && !hasDb) {
  throw new Error(
    "REQUIRE_RLS_TESTS is set but DATABASE_URL is not. scripts/test-rls.sh must provision a database " +
      "before running this suite — a silent skip would report success having verified nothing.",
  );
}

const ROLLBACK = "__pla1295_rollback__";
const ORG_A = "12951295-0000-4000-8000-00000000000a";
const ORG_B = "12951295-0000-4000-8000-00000000000b";
const LOC_A = "12951295-0003-4000-8000-00000000000a";
const FROM_YEAR = 2024; // leap year, so a Feb-29 source date exists
const TO_YEAR = 2025; // non-leap, so the clamp must fire

// Seeds in a flagged savepoint.
const seed = (tx: postgres.TransactionSql) =>
  withLegacyAnnualSeed(tx, (s) =>
    s.unsafe(`
  INSERT INTO public.organizations (id, name, slug) VALUES
    ('${ORG_A}', 'PLA-1295 Camp A', 'pla1295-it-a'),
    ('${ORG_B}', 'PLA-1295 Camp B', 'pla1295-it-b');

  INSERT INTO public.camp_years (year, org_id, status) VALUES
    (${FROM_YEAR}, '${ORG_A}', 'finalized'),
    (${FROM_YEAR}, '${ORG_B}', 'finalized');

  INSERT INTO public.inventory_locations (id, org_id, name, slug) VALUES
    ('${LOC_A}', '${ORG_A}', 'Warehouse', 'warehouse'),
    ('12951295-0003-4000-8000-00000000000b', '${ORG_B}', 'Warehouse B', 'warehouse');

  INSERT INTO public.vendors (id, org_id, name, year) VALUES
    ('12951295-0001-4000-8000-00000000000a', '${ORG_A}', 'Vendor A', ${FROM_YEAR}),
    ('12951295-0001-4000-8000-00000000000b', '${ORG_B}', 'Vendor B', ${FROM_YEAR});

  INSERT INTO public.inventory_items (id, org_id, name, category, location_id, year) VALUES
    ('12951295-0004-4000-8000-00000000000a', '${ORG_A}', 'Item A', 'tools', '${LOC_A}', ${FROM_YEAR}),
    ('12951295-0004-4000-8000-00000000000b', '${ORG_B}', 'Item B', 'tools', '12951295-0003-4000-8000-00000000000b', ${FROM_YEAR});

  INSERT INTO public.important_dates (id, org_id, title, date, end_date, year, category) VALUES
    ('12951295-0002-4000-8000-00000000000a', '${ORG_A}', 'Leap date', '${FROM_YEAR}-02-29', NULL, ${FROM_YEAR}, 'other'),
    ('12951295-0002-4000-8000-00000000000c', '${ORG_A}', 'Cross-year', '${FROM_YEAR}-12-28', '${FROM_YEAR + 1}-01-03', ${FROM_YEAR}, 'other'),
    ('12951295-0002-4000-8000-00000000000b', '${ORG_B}', 'Date B', '${FROM_YEAR}-08-25', NULL, ${FROM_YEAR}, 'other');
`),
  );

// Flagged as the lifecycle flags it: the camp_years insert inside is a legacy annual write.
const rollover = (tx: postgres.TransactionSql) =>
  withLegacyAnnualSeed(
    tx,
    (s) => s`SELECT public.rollover_year_into_event(${ORG_A}::uuid, ${FROM_YEAR}, ${TO_YEAR}, NULL)`,
  );

interface Captured {
  aYears: number[];
  bYears: number[];
  aVendors: string[];
  bVendors: string[];
  aInventory: string[];
  bInventory: string[];
  aDates: string[];
  bDates: string[];
  aYearRowsAfterRerun: number;
  aVendorsAfterRerun: number;
}

describe.skipIf(!hasDb || !requireRlsTests)("PLA-1295 rollover_year_into_event is org-scoped (integration)", () => {
  const client = postgres(databaseUrl ?? "", { max: 1 });
  const captured: Captured = {
    aYears: [],
    bYears: [],
    aVendors: [],
    bVendors: [],
    aInventory: [],
    bInventory: [],
    aDates: [],
    bDates: [],
    aYearRowsAfterRerun: 0,
    aVendorsAfterRerun: 0,
  };

  beforeAll(async () => {
    try {
      await client.begin(async (tx) => {
        const col = async (query: Promise<{ [k: string]: unknown }[]>, key: string) =>
          (await query).map((r) => r[key] as string | number);
        const count = async (query: Promise<{ n: string }[]>) => Number((await query)[0]?.n ?? 0);

        await seed(tx);
        // Roll only Camp A over; Camp B must be untouched.
        await rollover(tx);

        captured.aYears = (await col(
          tx`SELECT year FROM camp_years WHERE org_id = ${ORG_A} ORDER BY year`,
          "year",
        )) as number[];
        captured.bYears = (await col(
          tx`SELECT year FROM camp_years WHERE org_id = ${ORG_B} ORDER BY year`,
          "year",
        )) as number[];
        captured.aVendors = (await col(
          tx`SELECT name FROM vendors WHERE org_id = ${ORG_A} AND year = ${TO_YEAR}`,
          "name",
        )) as string[];
        captured.bVendors = (await col(
          tx`SELECT name FROM vendors WHERE org_id = ${ORG_B} AND year = ${TO_YEAR}`,
          "name",
        )) as string[];
        captured.aInventory = (await col(
          tx`SELECT name FROM inventory_items WHERE org_id = ${ORG_A} AND year = ${TO_YEAR}`,
          "name",
        )) as string[];
        captured.bInventory = (await col(
          tx`SELECT name FROM inventory_items WHERE org_id = ${ORG_B} AND year = ${TO_YEAR}`,
          "name",
        )) as string[];
        captured.aDates = (await col(
          tx`SELECT title || ' ' || to_char(date, 'YYYY-MM-DD') || '..' || coalesce(to_char(end_date, 'YYYY-MM-DD'), '') AS d FROM important_dates WHERE org_id = ${ORG_A} AND year = ${TO_YEAR} ORDER BY title`,
          "d",
        )) as string[];
        captured.bDates = (await col(
          tx`SELECT to_char(date, 'YYYY-MM-DD') AS date FROM important_dates WHERE org_id = ${ORG_B} AND year = ${TO_YEAR}`,
          "date",
        )) as string[];

        // Re-running must be a no-op, not duplicate the clones.
        await rollover(tx);
        captured.aYearRowsAfterRerun = await count(
          tx`SELECT count(*)::text AS n FROM camp_years WHERE org_id = ${ORG_A} AND year = ${TO_YEAR}`,
        );
        captured.aVendorsAfterRerun = await count(
          tx`SELECT count(*)::text AS n FROM vendors WHERE org_id = ${ORG_A} AND year = ${TO_YEAR}`,
        );

        throw new Error(ROLLBACK);
      });
    } catch (err) {
      if (!(err instanceof Error && err.message === ROLLBACK)) throw err;
    }
  });

  afterAll(async () => {
    await client.end();
  });

  it("creates the new camp year only for the calling org", () => {
    expect(captured.aYears).toEqual([FROM_YEAR, TO_YEAR]);
    expect(captured.bYears).toEqual([FROM_YEAR]);
  });

  it("clones the calling org's vendor + inventory config into the new year", () => {
    expect(captured.aVendors).toEqual(["Vendor A"]);
    expect(captured.aInventory).toEqual(["Item A"]);
  });

  it("clamps a Feb-29 date and keeps a year-crossing range in order", () => {
    expect(captured.aDates).toEqual([
      `Cross-year ${TO_YEAR}-12-28..${TO_YEAR + 1}-01-03`,
      `Leap date ${TO_YEAR}-02-28..`,
    ]);
  });

  it("does not clone another org's rows", () => {
    expect(captured.bVendors).toEqual([]);
    expect(captured.bInventory).toEqual([]);
    expect(captured.bDates).toEqual([]);
  });

  it("is idempotent — a repeated rollover neither duplicates the year nor the clones", () => {
    expect(captured.aYearRowsAfterRerun).toBe(1);
    expect(captured.aVendorsAfterRerun).toBe(1);
  });
});
