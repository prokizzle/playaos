import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "../../../..");
const MIGRATION = join(ROOT, "supabase/migrations/20260810070000_pla344_pgaudit.sql");
const RUNBOOK = join(ROOT, "docs/runbooks/pgaudit.md");

describe("PLA-344 pgaudit", () => {
  const sql = readFileSync(MIGRATION, "utf8");
  const md = readFileSync(RUNBOOK, "utf8");

  it("enables pgaudit and sets write/ddl/role logging", () => {
    expect(sql).toMatch(/CREATE EXTENSION IF NOT EXISTS pgaudit/i);
    expect(sql).toMatch(/pgaudit\.log\s*=\s*'write,\s*ddl,\s*role'/i);
    expect(sql).toMatch(/pgaudit\.log_parameter\s*=\s*on/i);
    expect(sql).toMatch(/pgaudit\.log_relation\s*=\s*on/i);
  });

  it("runbook covers Log Drains and member 30-day investigation", () => {
    expect(md).toMatch(/Log Drain/i);
    expect(md).toMatch(/30 days/i);
    expect(md).toMatch(/profile_edit_logs/i);
  });
});
