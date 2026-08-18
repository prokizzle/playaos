import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { inventoryItems } from "../schema/inventory";
import { campServices } from "../schema/org-content";
import { shiftTypes } from "../schema/shifts";
import { tasks } from "../schema/tasks";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260818193000_pla1032_camp_services.sql";

function resolveMigrationPath(relative: string): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const candidate = resolve(dir, relative);
    if (existsSync(candidate)) return candidate;
    dir = dirname(dir);
  }
  throw new Error(`Could not locate ${relative} from ${process.cwd()}`);
}

const migrationSql = readFileSync(resolveMigrationPath(MIGRATION_RELATIVE), "utf8");

describe("PLA-1032 camp_services org-scoped FKs", () => {
  it("migration creates camp_services with NOT NULL org_id and per-org unique slug", () => {
    expect(migrationSql).toMatch(/org_id uuid NOT NULL/i);
    expect(migrationSql).toMatch(/camp_services_org_id_slug_key UNIQUE \(org_id, slug\)/i);
    expect(migrationSql).toMatch(/camp_services_org_id_id_key UNIQUE \(org_id, id\)/i);
  });

  it("migration enables RLS, revokes anon, and SET NULLs only service_id", () => {
    expect(migrationSql).toMatch(/ALTER TABLE public\.camp_services ENABLE ROW LEVEL SECURITY/i);
    expect(migrationSql).toMatch(/REVOKE ALL ON TABLE public\.camp_services FROM anon, authenticated/i);
    expect(migrationSql).toMatch(/ON DELETE SET NULL \(service_id\)/i);
  });

  it("migration adds composite service_id FKs on shift_types, inventory_items, and tasks", () => {
    expect(migrationSql).toMatch(
      /shift_types_org_id_service_id_fkey[\s\S]*FOREIGN KEY \(org_id, service_id\) REFERENCES public\.camp_services \(org_id, id\)[\s\S]*NOT VALID/i,
    );
    expect(migrationSql).toMatch(
      /inventory_items_org_id_service_id_fkey[\s\S]*FOREIGN KEY \(org_id, service_id\) REFERENCES public\.camp_services \(org_id, id\)[\s\S]*NOT VALID/i,
    );
    expect(migrationSql).toMatch(
      /tasks_org_id_service_id_fkey[\s\S]*FOREIGN KEY \(org_id, service_id\) REFERENCES public\.camp_services \(org_id, id\)[\s\S]*NOT VALID/i,
    );
  });

  it("follow-up migration validates the NOT VALID FKs", () => {
    const validateSql = readFileSync(
      resolveMigrationPath("supabase/migrations/20260818193100_pla1032_validate_camp_services_fks.sql"),
      "utf8",
    );
    expect(validateSql).toMatch(/VALIDATE CONSTRAINT shift_types_org_id_service_id_fkey/i);
    expect(validateSql).toMatch(/VALIDATE CONSTRAINT inventory_items_org_id_service_id_fkey/i);
    expect(validateSql).toMatch(/VALIDATE CONSTRAINT tasks_org_id_service_id_fkey/i);
  });

  it("Drizzle schema declares matching unique keys and composite FKs", () => {
    const uniques = getTableConfig(campServices).uniqueConstraints.map((c) => c.name);
    expect(uniques).toContain("camp_services_org_id_slug_key");
    expect(uniques).toContain("camp_services_org_id_id_key");

    expect(getTableConfig(shiftTypes).foreignKeys.map((fk) => fk.getName())).toContain(
      "shift_types_org_id_service_id_fkey",
    );
    expect(getTableConfig(inventoryItems).foreignKeys.map((fk) => fk.getName())).toContain(
      "inventory_items_org_id_service_id_fkey",
    );
    expect(getTableConfig(tasks).foreignKeys.map((fk) => fk.getName())).toContain("tasks_org_id_service_id_fkey");
  });
});
