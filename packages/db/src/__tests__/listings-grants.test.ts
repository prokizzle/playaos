import { describe, expect, it } from "vitest";

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260731200000_pla1000_listings_table_grants.sql";

function resolveMigrationPath(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const candidate = resolve(dir, MIGRATION_RELATIVE);
    if (existsSync(candidate)) return candidate;
    dir = dirname(dir);
  }
  throw new Error(`Could not locate ${MIGRATION_RELATIVE} from ${process.cwd()}`);
}

const sql = readFileSync(resolveMigrationPath(), "utf8");

describe("PLA-1000 listings table grants", () => {
  it("revokes ALL privileges before re-granting column SELECT", () => {
    // REVOKE SELECT alone left INSERT/UPDATE/DELETE intact (the PLA-1000 bug).
    expect(sql).toMatch(/revoke all on public\.listings from anon, authenticated/i);
    expect(sql).toMatch(/revoke all on public\.listing_images from anon, authenticated/i);
    expect(sql).toMatch(/revoke all on public\.listing_flags from anon, authenticated/i);
    expect(sql).toMatch(/revoke all on public\.listing_replies from anon, authenticated/i);
  });

  it("re-grants public column SELECT without reply_email, including scope/org_id", () => {
    // Match the executable GRANT only (ignore comments that mention reply_email).
    const grant = sql.match(/^GRANT SELECT \(([\s\S]*?)\) ON public\.listings TO anon, authenticated;/m);
    expect(grant).not.toBeNull();
    expect(grant?.[1]).not.toMatch(/reply_email/);
    expect(grant?.[1]).toMatch(/\bscope\b/);
    expect(grant?.[1]).toMatch(/\borg_id\b/);
  });

  it("keeps authenticated owner write privileges on listings and images", () => {
    expect(sql).toMatch(/grant insert, update, delete on public\.listings to authenticated/i);
    expect(sql).toMatch(/grant insert, update, delete on public\.listing_images to authenticated/i);
  });

  it("does not grant anon any write privilege on marketplace tables", () => {
    expect(sql).not.toMatch(/grant\s+(insert|update|delete|all).*on public\.listings.*\bto anon\b/i);
    expect(sql).not.toMatch(/grant\s+(insert|update|delete|all).*on public\.listing_images.*\bto anon\b/i);
    expect(sql).not.toMatch(/grant\s+(insert|update|delete|all).*on public\.listing_flags.*\bto anon\b/i);
    expect(sql).not.toMatch(/grant\s+(insert|update|delete|all).*on public\.listing_replies.*\bto anon\b/i);
  });
});
