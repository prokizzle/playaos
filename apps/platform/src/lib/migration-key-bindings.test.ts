// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  assertKeyBindings,
  boundTableOf,
  decodeBindings,
  isReservedKey,
  KEY_TABLE_KEY,
  keyStateConflicts,
  knownKeyTable,
  loadKeyState,
  memberKeyFor,
  resolveMemberKey,
  tableBindingId,
  tableOfBindingId,
} from "./migration-key-bindings";
import { DEFAULT_KEY_TABLES } from "./migration-key-ownership";
import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import { RunPrerequisiteError } from "./migration-run-errors";
import { TARGET_TABLE_OBJECTS } from "./migration-target-schema";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

/** Every distinct `migration_id_map.source_table` in prod (wafflecamp), read by 22 on 2026-11-13. */
const PROD_KEYS = [
  "member_packing_items",
  "authuser:members",
  "profiles",
  "email_logs",
  "application_audit_logs",
  "packing_list_items",
  "document_signatures",
  "member_camp_years",
  "dues_payments",
  "shelter_assignments",
  "payments",
  "shelters",
  "applications",
  "profile_edit_logs",
  "pack_bin_items",
  "important_dates",
  "meeting_rsvps",
  "checklist_items",
  "member_tag_assignments",
  "playa_resources",
  "scholarships",
  "scholarships:discount_codes",
  "shelter_assignments:payer_requests",
  "account_merge_logs",
  "packing_list_categories",
  "documents",
  "shift_types",
  "meeting_date_options",
  "givebutter_widgets",
  "fee_tiers",
  "fee_assignments",
  "interviewer_availability",
  "meetings",
  "shifts",
  "pack_bins",
  "refund_events",
  "interviewers",
  "member_tags",
  "checklist_categories",
  "email_broadcast_recipients",
  "bike_types",
  "profiles:calendar_feed_tokens",
  "device_tokens",
  "sap_assignments",
  "dismissed_duplicates",
  "booking_links",
  "sap_allocations",
  "givebutter_active_tier",
  "application_messages",
  "interview_bookings",
  "email_broadcasts",
  "app_config",
  "bike_rentals",
];
const LEGACY_KEYS = ["profile_edit_logs", "account_merge_logs", "application_messages"];

/** The default plan with its two camp years picked, as the wizard runs it. */
const CONFIGURED_DEFAULT_PLAN: MappingPlan = {
  ...WAFW_DEFAULT_PLAN,
  tables: WAFW_DEFAULT_PLAN.tables.map((table) =>
    table.targetTable === "shelter_payer_requests"
      ? { ...table, columns: [...table.columns, { kind: "constant" as const, targetColumn: "year", value: "2024" }] }
      : table.targetTable === "givebutter_tier_mappings"
        ? { ...table, campYear: 2024 }
        : table,
  ),
};

function mapping(table: Partial<TableMapping> & Pick<TableMapping, "targetTable">): TableMapping {
  return {
    sourceTable: table.sourceTable ?? "src",
    enabled: true,
    idStrategy: { kind: "auto" },
    columns: [],
    fkRemaps: [],
    ...table,
  };
}

const planOf = (...tables: TableMapping[]): MappingPlan => ({ ...WAFW_DEFAULT_PLAN, tables });

/** An id map holding one row under each of `withRows`, and `bindings` (key → table) as binding rows. */
function idMap(withRows: readonly string[], bindings: Record<string, string> = {}) {
  return async (key: string): Promise<ReadonlyMap<string, string>> => {
    if (key === KEY_TABLE_KEY) return new Map(Object.entries(bindings).map(([k, table]) => [k, tableBindingId(table)]));
    return withRows.includes(key) ? new Map([["source-1", "00000000-0000-4000-8000-000000000001"]]) : new Map();
  };
}

const PROD = idMap(PROD_KEYS);

describe("tableBindingId", () => {
  it("gives every target table a distinct version 8 uuid that reads back to the table", () => {
    const tables = Object.keys(TARGET_TABLE_OBJECTS);
    const ids = tables.map(tableBindingId);

    expect(new Set(ids).size).toBe(tables.length);
    for (const [i, id] of ids.entries()) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(tableOfBindingId(id.toUpperCase())).toBe(tables[i]);
    }
  });

  it("reads an id naming no table this release knows as null", () => {
    expect(tableOfBindingId("00000000-0000-8000-8000-000000000000")).toBeNull();
  });
});

describe("the 53 prod keys", () => {
  it("are 49 keys the default plan assigns a table, the reserved auth-user key, and three legacy keys", () => {
    const reserved = PROD_KEYS.filter(isReservedKey);
    const known = PROD_KEYS.filter((key) => !isReservedKey(key) && knownKeyTable(key) !== undefined);
    const unknown = PROD_KEYS.filter((key) => !isReservedKey(key) && knownKeyTable(key) === undefined);

    expect(PROD_KEYS).toHaveLength(53);
    expect(reserved).toEqual(["authuser:members"]);
    expect(known).toHaveLength(49);
    expect(unknown.sort()).toEqual([...LEGACY_KEYS].sort());
  });

  it("bind each default key lazily to its default table, with no binding row yet", () => {
    const bindings = decodeBindings(new Map());
    for (const key of PROD_KEYS.filter((k) => !isReservedKey(k) && !LEGACY_KEYS.includes(k)))
      expect(boundTableOf(key, bindings)).toBe(DEFAULT_KEY_TABLES.get(key));
  });

  it("leave the default plan and the configured default plan clean", async () => {
    await expect(assertKeyBindings(WAFW_DEFAULT_PLAN, PROD)).resolves.toBeUndefined();
    await expect(assertKeyBindings(CONFIGURED_DEFAULT_PLAN, PROD)).resolves.toBeUndefined();
  });

  it("refuse a legacy key only when a plan uses it", async () => {
    for (const key of LEGACY_KEYS) {
      const plan = planOf(mapping({ targetTable: "bike_types", idMapKey: key }));
      const state = await loadKeyState(plan, PROD);

      expect(keyStateConflicts(plan, state)).toEqual([
        {
          key,
          table: "bike_types",
          message: `id map key "${key}" holds rows from an import before key binding, and its table is unknown; use another key`,
        },
      ]);
    }
  });
});

describe("keyStateConflicts", () => {
  it("refuses a key bound to one table for another table in a later run", async () => {
    const plan = planOf(mapping({ targetTable: "discount_codes", idMapKey: "K" }));
    const state = await loadKeyState(plan, idMap(["K"], { K: "bike_types" }));

    expect(keyStateConflicts(plan, state)).toEqual([
      {
        key: "K",
        table: "discount_codes",
        message:
          'id map key "K" names bike_types rows from an earlier import, so discount_codes may not use it; use another key',
      },
    ]);
  });

  it("accepts a key bound to the table that writes it", async () => {
    const plan = planOf(mapping({ targetTable: "bike_types", idMapKey: "K" }));
    expect(keyStateConflicts(plan, await loadKeyState(plan, idMap(["K"], { K: "bike_types" })))).toEqual([]);
  });

  it("refuses a default key bound to a table other than its default one", async () => {
    // A binding row wins over the default table: it records what an earlier run wrote.
    const plan = planOf(mapping({ targetTable: "bike_types", sourceTable: "bike_types" }));
    const state = await loadKeyState(plan, idMap(["bike_types"], { bike_types: "discount_codes" }));

    expect(keyStateConflicts(plan, state)).toMatchObject([{ key: "bike_types", table: "bike_types" }]);
  });

  it("refuses a key bound to a table this release does not know", async () => {
    const plan = planOf(mapping({ targetTable: "bike_types", idMapKey: "K" }));
    const lookup = async (key: string) =>
      key === KEY_TABLE_KEY ? new Map([["K", "00000000-0000-8000-8000-000000000000"]]) : new Map<string, string>();

    expect(keyStateConflicts(plan, await loadKeyState(plan, lookup))).toMatchObject([
      { key: "K", message: expect.stringContaining("bound to a table this release does not know") },
    ]);
  });

  it("refuses an unbound non-default key with rows, and accepts it while it holds none", async () => {
    const plan = planOf(mapping({ targetTable: "bike_types", idMapKey: "K" }));

    expect(keyStateConflicts(plan, await loadKeyState(plan, idMap(["K"])))).toMatchObject([{ key: "K" }]);
    expect(keyStateConflicts(plan, await loadKeyState(plan, idMap([])))).toEqual([]);
  });

  it("ignores disabled mappings", async () => {
    const plan = planOf(mapping({ targetTable: "discount_codes", idMapKey: "K", enabled: false }));
    expect(keyStateConflicts(plan, await loadKeyState(plan, idMap(["K"], { K: "bike_types" })))).toEqual([]);
  });
});

describe("assertKeyBindings", () => {
  it("throws key_conflict naming the table and the key, before anything is written", async () => {
    const plan = planOf(mapping({ targetTable: "discount_codes", idMapKey: "K" }));
    const run = assertKeyBindings(plan, idMap(["K"], { K: "bike_types" }));

    await expect(run).rejects.toBeInstanceOf(RunPrerequisiteError);
    await expect(run).rejects.toMatchObject({ reason: "key_conflict" });
    await expect(run).rejects.toThrow(/discount_codes: id map key "K" names bike_types rows.*Nothing was imported/);
  });
});

describe("memberKeyFor — the key members resolve through (#2512)", () => {
  const profiles = (table: Partial<TableMapping> = {}) =>
    mapping({ targetTable: "profiles", sourceTable: "members_src", ...table });
  const bound = (entries: Record<string, string>) =>
    decodeBindings(new Map(Object.entries(entries).map(([key, table]) => [key, tableBindingId(table)])));
  const conflict = { reason: "key_conflict" };

  it("is the profiles mapping's own key, never the key named by its source table", () => {
    // The scenario: an earlier run bound members_src to bike_types and filled it with chosen ids.
    const plan = planOf(profiles({ idMapKey: "P" }));
    expect(memberKeyFor(plan, bound({ members_src: "bike_types" }))).toBe("P");
  });

  it("accepts an enabled mapping's unbound key, which binds to profiles on its first write", () => {
    expect(memberKeyFor(planOf(profiles({ idMapKey: "P" })), bound({}))).toBe("P");
  });

  const signups = mapping({
    targetTable: "shift_signups",
    fkRemaps: [
      {
        sourceColumn: "member_id",
        targetColumn: "user_id",
        resolveVia: "member_id_to_profile_id",
        onUnresolved: "skip_row",
      },
    ],
  });

  it("reads no key for a disabled profiles mapping when nothing in the plan resolves members", () => {
    expect(memberKeyFor(planOf(profiles({ enabled: false })), bound({ members_src: "bike_types" }))).toBeUndefined();
  });

  it("refuses a disabled profiles mapping whose key an earlier import bound to another table", () => {
    const plan = planOf(profiles({ enabled: false }), signups);
    expect(() => memberKeyFor(plan, bound({ members_src: "bike_types" }))).toThrow(expect.objectContaining(conflict));
    expect(() => memberKeyFor(plan, bound({ members_src: "bike_types" }))).toThrow(
      /profiles mapping is off, so members resolve through id map key "members_src", which names bike_types rows/,
    );
  });

  it("refuses a disabled profiles mapping whose key no import bound to profiles", () => {
    expect(() => memberKeyFor(planOf(profiles({ enabled: false }), signups), bound({}))).toThrow(
      expect.objectContaining(conflict),
    );
  });

  it("accepts a disabled profiles mapping whose key an earlier import bound to profiles", () => {
    expect(memberKeyFor(planOf(profiles({ enabled: false })), bound({ members_src: "profiles" }))).toBe("members_src");
  });

  it("refuses two profiles mappings", () => {
    const plan = planOf(profiles({ enabled: false }), profiles({ sourceTable: "people" }));
    expect(() => memberKeyFor(plan, bound({ members_src: "profiles" }))).toThrow(expect.objectContaining(conflict));
  });

  it("uses the default profiles key for a plan with no profiles mapping, only while it names profiles", () => {
    const plan = planOf(mapping({ targetTable: "bike_types" }));
    expect(memberKeyFor(plan, bound({}))).toBe("profiles");
    expect(memberKeyFor(plan, bound({ profiles: "bike_types" }))).toBeUndefined();
  });

  it("resolves the default plan's key against the prod id map", async () => {
    await expect(resolveMemberKey(WAFW_DEFAULT_PLAN, PROD)).resolves.toBe("profiles");
  });
});
