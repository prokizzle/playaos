import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { profiles } from "./profiles";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260810110000_pla1026_profiles_array_defaults.sql";

function resolveMigrationPath(): string {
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

function columnDefaultSql(columnName: keyof typeof profiles._.columns): string {
  const column = getTableColumns(profiles)[columnName];
  const defaultValue = column.default;
  if (defaultValue && typeof defaultValue === "object" && "queryChunks" in defaultValue) {
    return defaultValue.queryChunks
      .map((chunk) => {
        if (typeof chunk === "string") return chunk;
        if (chunk && typeof chunk === "object" && "value" in chunk) {
          return String((chunk as { value: unknown }).value);
        }
        return "";
      })
      .join("");
  }
  return String(defaultValue ?? "");
}

describe("PLA-1026 profiles text[] defaults", () => {
  const arrayColumns = ["adminRoles", "shiftCapabilities", "teamInterests"] as const;

  it.each(arrayColumns)("declares empty-array default for %s (not a one-element empty string)", (columnName) => {
    const defaultSql = columnDefaultSql(columnName);
    expect(defaultSql).toMatch(/ARRAY\[\]::text\[\]/i);
    expect(defaultSql).not.toMatch(/\{""\}/);
  });

  it("migration aligns DB defaults and scrubs bogus '{\"\"}' rows", () => {
    expect(migrationSql).toMatch(/ALTER COLUMN "admin_roles" SET DEFAULT '\{\}'::text\[\]/i);
    expect(migrationSql).toMatch(/ALTER COLUMN "shift_capabilities" SET DEFAULT '\{\}'::text\[\]/i);
    expect(migrationSql).toMatch(/ALTER COLUMN "team_interests" SET DEFAULT '\{\}'::text\[\]/i);
    expect(migrationSql).toMatch(/WHERE "admin_roles" = '\{""\}'::text\[\]/i);
    expect(migrationSql).toMatch(/WHERE "shift_capabilities" = '\{""\}'::text\[\]/i);
    expect(migrationSql).toMatch(/WHERE "team_interests" = '\{""\}'::text\[\]/i);
  });
});
