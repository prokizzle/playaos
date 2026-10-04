// @vitest-environment node
import * as db from "@playa-os/db";
import { getTableColumns } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import type { ColumnMapping, TableMapping } from "./migration-mapping-types";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

/** Drizzle table objects keyed by the plan's snake_case target-table names (derived, not hand-listed). */
const TABLE_OBJECTS: Record<string, unknown> = {};
for (const val of Object.values(db)) {
  try {
    const name = getTableConfig(val as never).name;
    if (name) TABLE_OBJECTS[name] = val;
  } catch {
    // not a table export (relation, enum, function, …)
  }
}

/** Real DB column names of a target table, from the live Drizzle schema. */
function dbColumnNames(target: string): Set<string> {
  const tbl = TABLE_OBJECTS[target];
  if (!tbl) throw new Error(`no Drizzle table for ${target}`);
  return new Set(Object.values(getTableColumns(tbl as never)).map((c) => (c as { name: string }).name));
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
      "app_config",
      "application_audit_logs",
      "applications",
      "bike_inventory",
      "bike_rentals",
      "bike_types",
      "booking_links",
      "checklist_categories",
      "checklist_items",
      "device_tokens",
      "dismissed_duplicates",
      "document_signatures",
      "documents",
      "dues_payments",
      "email_broadcast_recipients",
      "email_broadcasts",
      "fee_assignments",
      "fee_tiers",
      "givebutter_widgets",
      "important_dates",
      "interview_bookings",
      "interviewer_availability",
      "interviewers",
      "meeting_date_options",
      "meeting_rsvps",
      "meetings",
      "member_camp_years",
      "member_tag_assignments",
      "member_tags",
      "packing_list_categories",
      "packing_list_items",
      "payments",
      "playa_resources",
      "profiles",
      "sap_allocations",
      "sap_assignments",
      "sap_day_allocations",
      "scholarships",
      "shelter_assignments",
      "shelters",
      "shift_signups",
      "shift_types",
      "shifts",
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
    }
  });

  it("uses the live (post-port) source table names", () => {
    // The live Waffles source has already applied the port renames, so every source table matches the
    // target name — the stale `members` / `payment_line_items` names made the plan unvalidatable.
    for (const t of WAFW_DEFAULT_PLAN.tables) {
      expect(t.sourceTable, `${t.targetTable} source table`).toBe(t.targetTable);
    }
  });

  it("keys profiles on the resolved target auth id and remaps its self-referential FK", () => {
    const p = table("profiles");
    expect(p.idStrategy).toEqual({ kind: "auth_provisioned", column: "id" });
    // referral_code / first_name / last_name auto-copy from the same-name source columns.
    expect(p.columns).toEqual([{ kind: "org_id", targetColumn: "org_id" }]);
    expect(p.fkRemaps).toContainEqual({
      sourceColumn: "referred_by_user_id",
      targetColumn: "referred_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    });
  });

  it("remaps every profile FK through the resolved profile id (source and target names agree)", () => {
    for (const t of WAFW_DEFAULT_PLAN.tables) {
      for (const fk of t.fkRemaps.filter((f) => f.resolveVia === "member_id_to_profile_id")) {
        // the live source already uses the same FK column names as the target.
        expect(fk.sourceColumn).toBe(fk.targetColumn);
      }
    }
  });

  it("resolves cross-table FKs through the referenced table's id-map", () => {
    // payments/shelters get fresh PKs, so a child's FK to them must resolve through their id-map
    // rather than auto-copy the stale source id.
    expect(table("dues_payments").fkRemaps).toContainEqual({
      sourceColumn: "payment_id",
      targetColumn: "payment_id",
      resolveVia: "table_id",
      mapKey: "payments",
      onUnresolved: "skip_row",
    });
    expect(table("shelter_assignments").fkRemaps).toContainEqual({
      sourceColumn: "shelter_id",
      targetColumn: "shelter_id",
      resolveVia: "table_id",
      mapKey: "shelters",
      onUnresolved: "skip_row",
    });
    expect(table("fee_assignments").fkRemaps).toContainEqual({
      sourceColumn: "fee_tier_id",
      targetColumn: "fee_tier_id",
      resolveVia: "table_id",
      mapKey: "fee_tiers",
      onUnresolved: "skip_row",
    });
  });

  it("covers every profile-referencing FK column with a remap", () => {
    // Source columns holding a source profile id MUST be remapped, or they'd carry a stale id past the
    // resolved profile PK. (Enumerated from the live Drizzle FK graph.)
    const expected: Record<string, string[]> = {
      profiles: ["referred_by_user_id"],
      applications: [
        "user_id",
        "referred_by_user_id",
        "reviewed_by_user_id",
        "decision_made_by_user_id",
        "assigned_interviewer_id",
      ],
      member_camp_years: ["user_id"],
      payments: ["user_id"],
      dues_payments: ["user_id", "paid_by_user_id"],
      fee_assignments: ["user_id", "assigned_by"],
      shelters: ["owner_user_id", "rv_dues_payer_user_id"],
      shelter_assignments: ["user_id"],
    };
    for (const [target, cols] of Object.entries(expected)) {
      const remapped = new Set(table(target).fkRemaps.map((fk) => fk.targetColumn));
      for (const col of cols) expect(remapped, `${target}.${col} not remapped`).toContain(col);
    }
  });

  it("does not fan out from members (the live source has real junction tables; discounts don't exist)", () => {
    for (const t of WAFW_DEFAULT_PLAN.tables) expect(t.fanouts ?? []).toEqual([]);
  });

  it("never set_null-resolves a NOT NULL target FK column", () => {
    for (const t of WAFW_DEFAULT_PLAN.tables) {
      const cols = Object.values(getTableColumns(TABLE_OBJECTS[t.targetTable] as never)) as {
        name: string;
        notNull: boolean;
      }[];
      const notNull = new Set(cols.filter((c) => c.notNull).map((c) => c.name));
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
    }
  });
});
