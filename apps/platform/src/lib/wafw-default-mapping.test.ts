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
      "availability_overrides",
      "bike_inventory",
      "bike_rentals",
      "bike_types",
      "booking_links",
      "checklist_categories",
      "checklist_items",
      "containers",
      "device_tokens",
      "discount_codes",
      "dismissed_duplicates",
      "document_signatures",
      "documents",
      "dues_payments",
      "email_broadcast_recipients",
      "email_broadcasts",
      "email_logs",
      "fee_assignments",
      "fee_tiers",
      "givebutter_tier_mappings",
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
      "packing_item_placements",
      "packing_item_status",
      "packing_item_status",
      "packing_list_categories",
      "packing_list_items",
      "payments",
      "personal_items",
      "playa_resources",
      "profile_calendar_feed_tokens",
      "profiles",
      "refund_events",
      "sap_allocations",
      "sap_assignments",
      "sap_day_allocations",
      "scholarships",
      "shelter_assignments",
      "shelter_payer_requests",
      "shelters",
      "shift_signups",
      "shift_types",
      "shifts",
    ]);
  });

  it("stamps tenant tables and excludes account-global packing targets", () => {
    for (const t of WAFW_DEFAULT_PLAN.tables) {
      const orgStamp = t.columns.find((c) => c.kind === "org_id");
      if (["containers", "packing_item_placements", "personal_items", "packing_item_status"].includes(t.targetTable)) {
        expect(orgStamp).toBeUndefined();
        continue;
      }
      expect(orgStamp, `${t.targetTable} missing org_id stamp`).toBeDefined();
      expect(orgStamp).toEqual({ kind: "org_id", targetColumn: "org_id" });
    }
  });

  it("never writes to a GENERATED column (e.g. profiles.name)", () => {
    expect(targetColumnsWritten(table("profiles")).has("name")).toBe(false);
    for (const t of WAFW_DEFAULT_PLAN.tables) {
      const generated = Object.values(getTableColumns(TABLE_OBJECTS[t.targetTable] as never))
        .filter((c) => (c as { generated?: unknown }).generated != null)
        .map((c) => (c as { name: string }).name);
      for (const col of generated) expect(targetColumnsWritten(t).has(col), `${t.targetTable}.${col}`).toBe(false);
    }
  });

  it("uses the live (post-port) source table names", () => {
    // The live Waffles source has already applied the port renames, so every source table matches the
    // target name — the stale `members` / `payment_line_items` names made the plan unvalidatable. The
    // exceptions are deliberate re-shapes of a differently-named or shared source table.
    const reshaped: Record<string, string> = {
      personal_items: "member_custom_packing_items",
      packing_item_status: "member_packing_items",
      containers: "pack_bins",
      packing_item_placements: "pack_bin_items",
      shelter_payer_requests: "shelter_assignments",
      givebutter_tier_mappings: "givebutter_active_tier",
      discount_codes: "scholarships",
      profile_calendar_feed_tokens: "profiles",
    };
    for (const t of WAFW_DEFAULT_PLAN.tables) {
      if (t.idMapKey === "member_custom_packing_items:status") {
        expect(t.sourceTable).toBe("member_custom_packing_items");
        continue;
      }
      expect(t.sourceTable, `${t.targetTable} source table`).toBe(reshaped[t.targetTable] ?? t.targetTable);
    }
  });

  it("keys profiles on the resolved target auth id and remaps its self-referential FK", () => {
    const p = table("profiles");
    expect(p.idStrategy).toEqual({ kind: "auth_provisioned", column: "id" });
    // referral_code / first_name / last_name auto-copy from the same-name source columns; the calendar
    // feed token is a bearer credential and never lands on profiles (it has no such column).
    expect(p.columns).toEqual([
      { kind: "org_id", targetColumn: "org_id" },
      { kind: "drop", sourceColumn: "calendar_feed_token", reason: "moved to profile_calendar_feed_tokens" },
    ]);
    expect(dbColumnNames("profiles").has("calendar_feed_token")).toBe(false);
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
        // the live source already uses the same FK column names as the target. The exceptions re-shape
        // a source row: payer requests, and a feed token keyed on its own profile's id.
        if (t.targetTable !== "shelter_payer_requests" && t.targetTable !== "profile_calendar_feed_tokens")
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

it("preserves event identity and system-date protection", () => {
  const mapping = WAFW_DEFAULT_PLAN.tables.find((table) => table.targetTable === "important_dates");
  expect(mapping?.columns).toEqual(
    expect.arrayContaining([
      { kind: "copy", sourceColumn: "slug", targetColumn: "slug" },
      { kind: "copy", sourceColumn: "is_system", targetColumn: "is_system" },
    ]),
  );
  expect(dbColumnNames("important_dates").has("slug")).toBe(true);
  expect(dbColumnNames("important_dates").has("is_system")).toBe(true);
});

describe("cutover data preservation", () => {
  it("renames the legacy Waffles base fee tier to the canonical base_dues name and keeps other names", () => {
    expect(table("fee_tiers").columns).toContainEqual({
      kind: "value_map",
      sourceColumn: "name",
      targetColumn: "name",
      map: { base: "base_dues" },
    });
    const nameMap = table("fee_tiers").columns.find((c) => c.kind === "value_map");
    // No fallback: standard / supporter / patron / rv_* pass through unchanged.
    expect(nameMap && "fallback" in nameMap).toBe(false);
  });

  it("resolves the base dues provider tier at run time and requires an operator camp year", () => {
    const provider = table("givebutter_tier_mappings");
    expect(provider.rowTransform).toBe("wafw_base_dues_provider");
    // No target UUID typed up front: fee_tier_id comes from the fee_tiers id-map.
    expect(targetColumnsWritten(provider).has("fee_tier_id")).toBe(false);
    expect(provider.campYear).toBeUndefined();
  });

  it("synthesizes a linked discount code for every migrated scholarship", () => {
    const codes = table("discount_codes");
    expect(codes).toMatchObject({
      sourceTable: "scholarships",
      idMapKey: "scholarships:discount_codes",
      rowTransform: "wafw_scholarship_discount_code",
    });
    expect(codes.columns).toEqual(
      expect.arrayContaining([
        { kind: "rename", sourceColumn: "promo_code", targetColumn: "code" },
        { kind: "rename", sourceColumn: "discount_amount", targetColumn: "discount_value" },
        { kind: "constant", targetColumn: "discount_type", value: "fixed" },
      ]),
    );
    expect(table("scholarships").fkRemaps).toContainEqual({
      sourceColumn: "id",
      targetColumn: "discount_code_id",
      resolveVia: "table_id",
      mapKey: "scholarships:discount_codes",
      onUnresolved: "set_null",
    });
    // The code row precedes the scholarship that links to it.
    const order = WAFW_DEFAULT_PLAN.tables.map((t) => t.targetTable);
    expect(order.indexOf("discount_codes")).toBeLessThan(order.indexOf("scholarships"));
  });

  it("maps refund events with their payment and linking admin remapped", () => {
    const refunds = table("refund_events");
    expect(refunds.rowTransform).toBe("wafw_refund_event");
    expect(refunds.fkRemaps).toEqual([
      {
        sourceColumn: "payment_id",
        targetColumn: "payment_id",
        resolveVia: "table_id",
        mapKey: "payments",
        onUnresolved: "set_null",
      },
      {
        sourceColumn: "linked_by",
        targetColumn: "linked_by",
        resolveVia: "member_id_to_profile_id",
        onUnresolved: "set_null",
      },
    ]);
  });

  it("maps interviewer availability overrides through the interviewers id-map", () => {
    expect(table("availability_overrides").fkRemaps).toEqual([
      {
        sourceColumn: "interviewer_id",
        targetColumn: "interviewer_id",
        resolveVia: "table_id",
        mapKey: "interviewers",
        onUnresolved: "skip_row",
      },
    ]);
  });

  it("moves interviewer calendar feed tokens into the deny-all side table keyed on the resolved profile", () => {
    const tokens = table("profile_calendar_feed_tokens");
    expect(tokens).toMatchObject({
      sourceTable: "profiles",
      idMapKey: "profiles:calendar_feed_tokens",
      rowTransform: "wafw_calendar_feed_token",
    });
    expect(tokens.columns).toContainEqual({
      kind: "rename",
      sourceColumn: "calendar_feed_token",
      targetColumn: "token",
    });
    expect(tokens.fkRemaps).toEqual([
      {
        sourceColumn: "id",
        targetColumn: "profile_id",
        resolveVia: "member_id_to_profile_id",
        onUnresolved: "skip_row",
      },
    ]);
    // Its own id-map key: sharing the profiles map would mark every token as already imported.
    expect(tokens.idMapKey).not.toBe(table("profiles").sourceTable);
    const order = WAFW_DEFAULT_PLAN.tables.map((t) => t.targetTable);
    expect(order.indexOf("profiles")).toBeLessThan(order.indexOf("profile_calendar_feed_tokens"));
  });

  it("imports failed or queued email logs in a terminal status so email_retries stays the only retry path", () => {
    expect(table("email_logs").columns).toContainEqual({
      kind: "value_map",
      sourceColumn: "status",
      targetColumn: "status",
      map: { failed: "legacy_failed", queued: "legacy_unsent", retrying: "legacy_unsent" },
    });
  });
});
