import { getTableColumns, getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { orgGoogleConnections } from "./schema/schema";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260528050000_org_google_connections.sql";

function resolveMigrationPath(): string {
  // Walk up from cwd (packages/db when run via --filter, repo root otherwise) to the monorepo root.
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const candidate = resolve(dir, MIGRATION_RELATIVE);
    if (existsSync(candidate)) {
      return candidate;
    }
    dir = dirname(dir);
  }
  throw new Error(`Could not locate ${MIGRATION_RELATIVE} from ${process.cwd()}`);
}

const migrationSql = readFileSync(resolveMigrationPath(), "utf8");

describe("orgGoogleConnections schema", () => {
  it("is the org_google_connections table", () => {
    expect(getTableName(orgGoogleConnections)).toBe("org_google_connections");
  });

  it("exposes the expected columns", () => {
    const columns = Object.keys(getTableColumns(orgGoogleConnections));
    expect(columns).toEqual(
      expect.arrayContaining([
        "id",
        "orgId",
        "accessToken",
        "refreshToken",
        "tokenExpiresAt",
        "grantedScopes",
        "connectedByUserId",
        "calendarId",
        "calendarName",
        "createdAt",
        "updatedAt",
      ]),
    );
  });

  it("has an admin-only RLS policy and no broad member select", () => {
    // RLS is enabled on the table.
    expect(migrationSql).toMatch(/enable row level security/i);

    // Single all-actions admin policy gated on admin/super_admin role.
    expect(migrationSql).toContain('create policy "org_google_connections_all_admin"');
    expect(migrationSql).toMatch(/for all to authenticated/i);
    expect(migrationSql).toMatch(/p\.role in \('admin', 'super_admin'\)/);

    // Tokens are row-level secrets: NO broad org-member SELECT policy.
    expect(migrationSql).not.toMatch(/for select/i);
  });
});
