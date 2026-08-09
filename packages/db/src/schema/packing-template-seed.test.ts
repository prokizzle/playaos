import { describe, expect, it } from "vitest";

import { buildSeedSql } from "../../../../scripts/generate-packing-template-seed-sql";
import { generateTemplateRows } from "../seed/packing-template/generator";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../../../..");
// Filenames are timestamp-prefixed, so sorting and taking the last one always targets the most
// recently generated migration. globSync's match order is not otherwise guaranteed, and once a
// second *_seed_packing_template.sql exists (a future source.ts regeneration), an unsorted glob
// could nondeterministically grab the older, now-intentionally-stale file instead.
const files = globSync("supabase/migrations/*_seed_packing_template.sql", { cwd: root }).sort();
const file = files[files.length - 1];

describe("packing template seed migration", () => {
  it("exists", () => {
    expect(file, "run scripts/generate-packing-template-seed-sql.ts to create it").toBeTruthy();
  });

  it("has one INSERT VALUES row per item the generator currently produces", () => {
    // A count mismatch means source.ts changed after this migration was generated — the migration
    // is stale and must be regenerated (a new migration, not an edit to this one — Supabase never
    // re-runs an applied file). This test is the tripwire for that drift.
    const sql = readFileSync(join(root, file), "utf8");
    const rows = generateTemplateRows();
    const valueLines = sql.match(/^\s*\(/gm) ?? [];
    expect(valueLines.length, "migration row count vs. generateTemplateRows() output").toBe(rows.length);
  });

  it("every generated slug appears in the migration text", () => {
    // Complements the count check: catches a swap (same count, wrong rows) that a bare count
    // comparison would miss.
    const sql = readFileSync(join(root, file), "utf8");
    const rows = generateTemplateRows();
    const missing = rows.filter((r) => !sql.includes(`'${r.slug}'`)).map((r) => r.slug);
    expect(missing, "slugs missing from the seed migration").toEqual([]);
  });

  it("upserts on slug, matching seedPackingTemplate's own conflict target", () => {
    const sql = readFileSync(join(root, file), "utf8");
    expect(sql).toMatch(/ON CONFLICT\s*\(\s*slug\s*\)\s*DO UPDATE/i);
  });

  it("matches buildSeedSql()'s output byte-for-byte", () => {
    // The count and slug-presence checks above pin row *identity* but not row *content* — editing
    // a notes/contested string, swapping a source URL, changing a shelters array, or reordering two
    // items within a category (which silently changes sort_order) would leave those checks green
    // while shipping stale content. A full byte-for-byte diff against a freshly rebuilt SQL string
    // catches all of that; buildSeedSql() is deterministic (depends only on generateTemplateRows()'s
    // current output), so this doesn't flake.
    const sql = readFileSync(join(root, file), "utf8");
    expect(sql).toBe(buildSeedSql());
  });
});
