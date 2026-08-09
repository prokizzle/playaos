import { describe, expect, it } from "vitest";

import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [file] = globSync("supabase/migrations/*_packing_template_composition.sql", {
  cwd: join(import.meta.dirname, "../../../.."),
});
const sql = readFileSync(join(import.meta.dirname, "../../../..", file), "utf8");

describe("packing template migration", () => {
  it("enables RLS on all three owner-scoped tables", () => {
    // A table created without ENABLE ROW LEVEL SECURITY has its policies ignored
    // entirely — the policy text below would read as protection while granting all.
    for (const table of ["packing_template_hides_org", "packing_template_hides_user", "packing_item_status"]) {
      expect(sql).toMatch(new RegExp(`ALTER TABLE public\\.${table}\\s+ENABLE ROW LEVEL SECURITY`, "i"));
    }
  });

  it("declares the slug unique constraint that identity depends on", () => {
    expect(sql).toMatch(/packing_template_items_slug_key/);
  });
});
