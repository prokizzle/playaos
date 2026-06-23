// @vitest-environment node
import {
  applications,
  discountsApplied,
  duesPayments,
  feeAssignments,
  memberCampYears,
  payments,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db";
import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import type { ColumnMapping, TableMapping } from "./migration-mapping-types";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

/** Drizzle table objects keyed by the plan's snake_case target-table names. */
const TABLE_OBJECTS = {
  profiles,
  applications,
  member_camp_years: memberCampYears,
  payments,
  dues_payments: duesPayments,
  shelters,
  shelter_assignments: shelterAssignments,
  fee_assignments: feeAssignments,
  discounts_applied: discountsApplied,
} as const;

/** Real DB column names of a target table, from the live Drizzle schema. */
function dbColumnNames(target: string): Set<string> {
  const tbl = TABLE_OBJECTS[target as keyof typeof TABLE_OBJECTS];
  return new Set(Object.values(getTableColumns(tbl)).map((c) => c.name));
}

/** Every target column a table mapping explicitly writes (columns + fk remaps). */
function targetColumnsWritten(t: TableMapping): Set<string> {
  const out = new Set<string>();
  const addColumn = (c: ColumnMapping) => {
    if (c.kind === "split") for (const col of c.targetColumns) out.add(col);
    else if (c.kind !== "drop") out.add(c.targetColumn);
  };
  for (const c of t.columns) addColumn(c);
  for (const fk of t.fkRemaps) out.add(fk.targetColumn);
  return out;
}

function table(target: string): TableMapping {
  const t = WAFW_DEFAULT_PLAN.tables.find((x) => x.targetTable === target);
  if (!t) throw new Error(`no mapping for ${target}`);
  return t;
}

describe("WAFW_DEFAULT_PLAN", () => {
  it("has the expected plan envelope", () => {
    expect(WAFW_DEFAULT_PLAN.version).toBe(1);
    expect(WAFW_DEFAULT_PLAN.sourceProfile).toBe("wafw");
    expect(WAFW_DEFAULT_PLAN.unmappedSourcePolicy).toBe("warn");
    expect(WAFW_DEFAULT_PLAN.tables.map((t) => t.targetTable).sort()).toEqual([
      "applications",
      "dues_payments",
      "member_camp_years",
      "payments",
      "profiles",
      "shelter_assignments",
      "shelters",
    ]);
  });

  it("stamps the org_id on every target table", () => {
    for (const t of WAFW_DEFAULT_PLAN.tables) {
      const orgStamp = t.columns.find((c) => c.kind === "org_id");
      expect(orgStamp, `${t.targetTable} missing org_id stamp`).toBeDefined();
      expect(orgStamp).toEqual({ kind: "org_id", targetColumn: "org_id" });
    }
  });

  it("never writes to the GENERATED profiles.name column", () => {
    for (const t of WAFW_DEFAULT_PLAN.tables) {
      expect(targetColumnsWritten(t).has("name")).toBe(false);
      for (const fan of t.fanouts ?? []) {
        for (const c of fan.columns) {
          if (c.kind !== "drop" && c.kind !== "split") expect(c.targetColumn).not.toBe("name");
        }
      }
    }
  });

  it("resolves the port's member→profile FK renames consistently", () => {
    for (const t of WAFW_DEFAULT_PLAN.tables) {
      for (const fk of t.fkRemaps) {
        expect(fk.resolveVia).toBe("member_id_to_profile_id");
        expect(fk.sourceColumn).toMatch(/member_id$/);
        expect(fk.targetColumn).toMatch(/user_id$/);
      }
    }
  });

  it("maps members → profiles with id = auth_user_id, the splits, and the referral_code generator", () => {
    const profiles = table("profiles");
    expect(profiles.sourceTable).toBe("members");
    expect(profiles.idStrategy).toEqual({ kind: "source_column", column: "auth_user_id" });

    const written = targetColumnsWritten(profiles);
    // The genuine blockers (no same-name source / needs transform) are all satisfied.
    for (const required of ["first_name", "last_name", "referral_code", "org_id", "referred_by_user_id"]) {
      expect(written.has(required), `profiles missing ${required}`).toBe(true);
    }
    // name → first/last split; emergency_contact → 3-column split.
    expect(profiles.columns).toContainEqual({
      kind: "split",
      sourceColumn: "name",
      transform: "split_name_on_first_space",
      targetColumns: ["first_name", "last_name"],
    });
    expect(profiles.columns).toContainEqual({
      kind: "split",
      sourceColumn: "emergency_contact",
      transform: "parse_emergency_contact",
      targetColumns: ["emergency_contact_name", "emergency_contact_relationship", "emergency_contact_phone"],
    });
    expect(profiles.columns).toContainEqual({
      kind: "generated",
      targetColumn: "referral_code",
      generator: "referral_code",
    });
  });

  it("fans out members.fee_tier_id / discount_code_id into junction rows", () => {
    const profiles = table("profiles");
    const targets = (profiles.fanouts ?? []).map((f) => f.targetTable).sort();
    expect(targets).toEqual(["discounts_applied", "fee_assignments"]);
    for (const fan of profiles.fanouts ?? []) {
      expect(fan.whenNull).toBe("skip");
      expect(fan.yearFrom).toBe("year_joined_or_created_at");
      // the engine fills the junction row's user_id (parent profile) + year explicitly.
      expect(fan.parentUserIdColumn).toBe("user_id");
      expect(fan.yearColumn).toBe("year");
      // each fan-out row carries the org_id stamp.
      expect(fan.columns).toContainEqual({ kind: "org_id", targetColumn: "org_id" });
    }
  });

  it("renames the source table for the port's table renames + resolves the member FK per table", () => {
    expect(table("dues_payments").sourceTable).toBe("payment_line_items");
    // every non-profiles table resolves its member→user_id FK.
    for (const target of ["member_camp_years", "applications", "payments", "dues_payments", "shelter_assignments"]) {
      const t = table(target);
      expect(t.fkRemaps.some((fk) => fk.targetColumn === "user_id")).toBe(true);
    }
    // shelters keys its member FK as owner_user_id, not user_id.
    expect(table("shelters").fkRemaps.some((fk) => fk.targetColumn === "owner_user_id")).toBe(true);
  });

  it("never set_null-resolves a NOT NULL target FK column", () => {
    for (const t of WAFW_DEFAULT_PLAN.tables) {
      const cols = getTableColumns(TABLE_OBJECTS[t.targetTable as keyof typeof TABLE_OBJECTS]);
      const notNull = new Set(
        Object.values(cols)
          .filter((c) => c.notNull)
          .map((c) => c.name),
      );
      for (const fk of t.fkRemaps) {
        if (notNull.has(fk.targetColumn)) {
          expect(fk.onUnresolved, `${t.targetTable}.${fk.targetColumn} is NOT NULL — cannot set_null`).not.toBe(
            "set_null",
          );
        }
      }
    }
  });

  it("only writes target columns that exist in the live Drizzle schema", () => {
    for (const t of WAFW_DEFAULT_PLAN.tables) {
      const valid = dbColumnNames(t.targetTable);
      for (const col of targetColumnsWritten(t)) {
        expect(valid, `${t.targetTable}.${col} is not a real column`).toContain(col);
      }
      for (const fan of t.fanouts ?? []) {
        const fanValid = dbColumnNames(fan.targetTable);
        const written = new Set<string>([fan.parentUserIdColumn, fan.yearColumn]);
        for (const c of fan.columns) {
          if (c.kind === "split") for (const tc of c.targetColumns) written.add(tc);
          else if (c.kind !== "drop") written.add(c.targetColumn);
        }
        for (const col of written) {
          expect(fanValid, `${fan.targetTable}.${col} is not a real column`).toContain(col);
        }
      }
    }
  });
});
