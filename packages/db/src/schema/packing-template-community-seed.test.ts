import { describe, expect, it } from "vitest";

import { buildCommunitySeedSql } from "../../../../scripts/generate-packing-template-seed-sql";
import { generateCommunityTemplateRows } from "../seed/packing-template/generator";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../../../..");
// Same rationale as packing-template-seed.test.ts: sort and take the last match so a future
// regeneration (a second file matching this glob) can't be picked nondeterministically.
const files = globSync("supabase/migrations/*_seed_packing_template_community_source.sql", { cwd: root }).sort();
const file = files[files.length - 1];

describe("packing template community-source seed migration", () => {
  it("exists", () => {
    expect(file, "run scripts/generate-packing-template-seed-sql.ts community to create it").toBeTruthy();
  });

  it("has one INSERT VALUES row per item the generator currently produces", () => {
    const sql = readFileSync(join(root, file), "utf8");
    const rows = generateCommunityTemplateRows();
    const valueLines = sql.match(/^\s*\(/gm) ?? [];
    expect(valueLines.length, "migration row count vs. generateCommunityTemplateRows() output").toBe(rows.length);
  });

  it("every generated slug appears in the migration text", () => {
    const sql = readFileSync(join(root, file), "utf8");
    const rows = generateCommunityTemplateRows();
    const missing = rows.filter((r) => !sql.includes(`'${r.slug}'`)).map((r) => r.slug);
    expect(missing, "slugs missing from the seed migration").toEqual([]);
  });

  it("upserts on slug and sets source_list, matching the community generator's shape", () => {
    const sql = readFileSync(join(root, file), "utf8");
    expect(sql).toMatch(/ON CONFLICT\s*\(\s*slug\s*\)\s*DO UPDATE/i);
    expect(sql).toMatch(/source_list\s*=\s*excluded\.source_list/i);
    expect(sql).toMatch(/WHERE\s+packing_template_items\.source_list\s*=\s*'community'/i);
  });

  it("matches buildCommunitySeedSql()'s output byte-for-byte", () => {
    const sql = readFileSync(join(root, file), "utf8");
    expect(sql).toBe(buildCommunitySeedSql());
  });
});
