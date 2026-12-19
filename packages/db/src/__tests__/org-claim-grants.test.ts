/**
 * Static regression guard for the org-claim token threat model (SUPA-01 / SUPA-02).
 *
 * Any member can obtain an org-claim JWT through the per-org public PKCE client, so
 * browser roles must not be able to write money/applications tables over PostgREST,
 * and `profiles_select` must not expose every member's PII to every member.
 * Runs without a database: reads migrations and supabase/rls-snapshot.json from disk.
 */

import { describe, expect, it } from "vitest";

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

function findUp(relative: string): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const candidate = resolve(dir, relative);
    if (existsSync(candidate)) return candidate;
    dir = dirname(dir);
  }
  throw new Error(`Could not locate ${relative} from ${process.cwd()}`);
}

const migrationsDir = findUp("supabase/migrations");
const allMigrationSql = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(resolve(migrationsDir, f), "utf8"))
  .join("\n");

const WRITE_LOCKED_TABLES = ["payments", "dues_payments", "dues_collections", "applications"] as const;

describe("SUPA-01: browser roles cannot write payments/dues/applications", () => {
  it.each(WRITE_LOCKED_TABLES)(
    "a migration revokes INSERT/UPDATE/DELETE/TRUNCATE on %s from anon and authenticated",
    (table) => {
      const re = new RegExp(
        `revoke\\s+insert,\\s*update,\\s*delete,\\s*truncate\\s+on\\s+(?:table\\s+)?(?:"?public"?\\.)?"?${table}"?\\s+from\\s+(anon|authenticated)\\b`,
        "gi",
      );
      const roles = new Set([...allMigrationSql.matchAll(re)].map((m) => m[1].toLowerCase()));
      expect([...roles].sort()).toEqual(["anon", "authenticated"]);
    },
  );
});

describe("SUPA-02: profiles_select is not org-wide", () => {
  const snapshot = JSON.parse(readFileSync(findUp("supabase/rls-snapshot.json"), "utf8")) as {
    tables: { table: string; policies: { name: string; using: string | null }[] }[];
  };
  const policy = snapshot.tables
    .find((t) => t.table === "profiles")
    ?.policies.find((p) => p.name === "profiles_select");

  it("restricts reads to the caller's own profile or an org admin", () => {
    expect(policy?.using).toMatch(/current_supabase_user_id\(\)/);
    expect(policy?.using).toMatch(/current_is_org_admin\(/);
  });
});

describe("SUPA-01: payments_select is not org-wide", () => {
  const snapshot = JSON.parse(readFileSync(findUp("supabase/rls-snapshot.json"), "utf8")) as {
    tables: { table: string; policies: { name: string; using: string | null }[] }[];
  };
  const policy = snapshot.tables
    .find((t) => t.table === "payments")
    ?.policies.find((p) => p.name === "payments_select");

  it("restricts reads to org admins or the payer's own rows", () => {
    expect(policy?.using).toMatch(/current_is_org_admin\(/);
    expect(policy?.using).toMatch(/current_profile_ids_in_org\(/);
  });
});
