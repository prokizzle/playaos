import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The annual kitchen_allergy_alerts view must not derive its year from the clock (playa-0i3qp.11.16,
 * ADR-132). The runtime check is kitchen-allergy-alerts-year.integration.test.ts; this one fails
 * without a database when the drizzle definition or its migration brings the clock back.
 */

const CLOCK = /\bCURRENT_DATE\b|\bnow\(\)|\bCURRENT_TIMESTAMP\b|\blocaltimestamp\b/i;
const MIGRATIONS = [
  "20261109120000_kitchen_allergy_alerts_camp_year.sql",
  "20261109130000_kitchen_allergy_alerts_annual_headcount.sql",
];

function between(text: string, start: string, end: string): string {
  const from = text.indexOf(start);
  if (from < 0) throw new Error(`missing ${start}`);
  const to = text.indexOf(end, from);
  if (to < 0) throw new Error(`missing ${end} after ${start}`);
  return text.slice(from, to);
}

describe("kitchen_allergy_alerts has no clock (playa-0i3qp.11.16)", () => {
  it("the drizzle view keys year on member_camp_years.year", () => {
    const views = readFileSync(join(__dirname, "views.ts"), "utf8");
    const block = between(views, 'pgView("kitchen_allergy_alerts"', "export const ");
    expect(block).not.toMatch(CLOCK);
    expect(block).toMatch(/cy\.year,/);
    expect(block).toMatch(/year: integer\(\)/);
  });

  it.each(MIGRATIONS)("%s's view body reads no clock", (file) => {
    const migration = readFileSync(join(__dirname, "../../../../supabase/migrations", file), "utf8");
    const body = between(migration, 'CREATE VIEW "public"."kitchen_allergy_alerts"', ";");
    expect(body).not.toMatch(CLOCK);
    expect(body).toMatch(/GROUP BY p\.org_id, cy\.year, cy\.arrival_date/);
  });

  it("the drizzle view counts the annual headcount (playa-0i3qp.11.46)", () => {
    const views = readFileSync(join(__dirname, "views.ts"), "utf8");
    const block = between(views, 'pgView("kitchen_allergy_alerts"', "export const ");
    expect(block).toMatch(/cy\.attendance_response = 'attending'/);
    expect(block).toMatch(/is_camp_headcount_profile_role\(p\.role\)/);
    expect(block).toMatch(/LEFT JOIN LATERAL unnest/);
  });
});

describe("kitchen allergy views ignore 'none' in any case or padding (playa-0i3qp.11.47)", () => {
  const CASE_SENSITIVE_NONE = /restriction\.value <> 'none'/;
  const NORMALIZED_NONE = /lower\(btrim\(restriction\.value\)\) <> 'none'/g;
  const views = readFileSync(join(__dirname, "views.ts"), "utf8");
  const migration = readFileSync(
    join(__dirname, "../../../../supabase/migrations", "20261109140000_kitchen_allergy_alerts_none_normalized.sql"),
    "utf8",
  );

  it.each([
    ["event_kitchen_allergy_alerts", 'pgView("event_kitchen_allergy_alerts"'],
    ["kitchen_allergy_alerts", 'pgView("kitchen_allergy_alerts"'],
  ])("the drizzle %s compares the trimmed, lowercased value", (_name, start) => {
    const block = between(views, start, "export const ");
    expect(block).not.toMatch(CASE_SENSITIVE_NONE);
    expect(block.match(NORMALIZED_NONE)).toHaveLength(3);
    expect(block).toMatch(/array_agg\(DISTINCT btrim\(restriction\.value\)/);
  });

  it.each([
    ["event_kitchen_allergy_alerts", "CREATE OR REPLACE VIEW public.event_kitchen_allergy_alerts"],
    ["kitchen_allergy_alerts", 'CREATE OR REPLACE VIEW "public"."kitchen_allergy_alerts"'],
  ])("the migration's %s compares the trimmed, lowercased value", (_name, start) => {
    const body = between(migration, start, "GROUP BY");
    expect(body).not.toMatch(CASE_SENSITIVE_NONE);
    expect(body.match(NORMALIZED_NONE)).toHaveLength(3);
    expect(body).toMatch(/array_agg\(DISTINCT btrim\(restriction\.value\)/);
  });
});
