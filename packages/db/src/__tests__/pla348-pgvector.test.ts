import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "../../../..");

describe("PLA-348 pgvector", () => {
  it("is enabled in BM hybrid search migration", () => {
    const sql = readFileSync(join(ROOT, "supabase/migrations/20260805004022_pla1018_bm_hybrid_search.sql"), "utf8");
    expect(sql).toMatch(/CREATE EXTENSION IF NOT EXISTS vector/i);
  });

  it("affirms extension in PLA-348 migration", () => {
    const sql = readFileSync(join(ROOT, "supabase/migrations/20260810090000_pla348_pgvector_affirm.sql"), "utf8");
    expect(sql).toMatch(/CREATE EXTENSION IF NOT EXISTS vector/i);
  });

  it("has a runbook", () => {
    const md = readFileSync(join(ROOT, "docs/runbooks/pgvector-ai-search.md"), "utf8");
    expect(md).toMatch(/bm_embeddings/i);
  });
});
