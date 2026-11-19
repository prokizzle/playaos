// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import {
  distinctRequirements,
  MAX_REQUIREMENT_LENGTH,
  mappingOfRequirement,
  REQUIREMENT_FORMAT,
  reduceMapping,
  requirementOf,
} from "./migration-requirements";

const rentals: TableMapping = {
  sourceTable: "bike_rentals",
  targetTable: "bike_rentals",
  enabled: false,
  idStrategy: { kind: "auto" },
  columns: [
    { kind: "org_id", targetColumn: "org_id" },
    { kind: "copy", sourceColumn: "note", targetColumn: "note" },
    { kind: "drop", sourceColumn: "year", reason: "test" },
  ],
  fkRemaps: [
    { sourceColumn: "member_id", targetColumn: "user_id", resolveVia: "member_id_to_profile_id", onUnresolved: "fail" },
    {
      sourceColumn: "bike_id",
      targetColumn: "bike_id",
      resolveVia: "table_id",
      mapKey: "bike_inventory",
      onUnresolved: "fail",
    },
  ],
};

/** A group C child: its parent reference is copied, and its member resolves through the member map. */
const signups: TableMapping = {
  ...rentals,
  sourceTable: "shift_signups",
  targetTable: "shift_signups",
  columns: [
    { kind: "org_id", targetColumn: "org_id" },
    { kind: "copy", sourceColumn: "shift_id", targetColumn: "shift_id" },
  ],
  fkRemaps: [rentals.fkRemaps[0] as TableMapping["fkRemaps"][number]],
};

/** A group C child whose id comes from a source column, which auto-copy then leaves out. */
const keyedSignups: TableMapping = { ...signups, idStrategy: { kind: "source_column", column: "legacy_id" } };

describe("reduceMapping", () => {
  it("keeps only what decides a row's year and selection: year columns and table-id parents", () => {
    expect(reduceMapping(rentals)).toEqual({
      sourceTable: "bike_rentals",
      targetTable: "bike_rentals",
      enabled: true,
      idStrategy: { kind: "auto" },
      columns: [{ kind: "drop", sourceColumn: "year", reason: "test" }],
      fkRemaps: [
        {
          sourceColumn: "bike_id",
          targetColumn: "bike_id",
          resolveVia: "table_id",
          mapKey: "bike_inventory",
          onUnresolved: "fail",
        },
      ],
    });
  });

  // 22 (#2512): finalize rebuilds a group C child with the runner's builder, so it needs every input
  // that decides the parent the row names, and every remap that can drop the row first.
  it("keeps a group C child's columns and every remap, member ones included", () => {
    expect(reduceMapping(signups)).toMatchObject({ columns: signups.columns, fkRemaps: signups.fkRemaps });
  });

  // Copilot 4559528417: finalize runs with the default plan, so the member map and the id strategy
  // (whose column auto-copy skips) must come from the record, not from finalize's plan.
  it("keeps a group C child's id strategy and the member map its plan resolved members through", () => {
    expect(reduceMapping(keyedSignups, "wafw_members")).toMatchObject({
      idStrategy: { kind: "source_column", column: "legacy_id" },
      memberMapKey: "wafw_members",
    });
  });

  // Copilot r4559883575: a recorded requirement is read with what it recorded, never completed from
  // the plan finalize runs with.
  it("keeps a recorded requirement's member map, and its absence, whatever the finalize plan", () => {
    const keyed = mappingOfRequirement(requirementOf(signups, "wafw_members"));
    const keyless = mappingOfRequirement(requirementOf(signups));
    const [withKey, withoutKey] = distinctRequirements([], "profiles", [keyed, keyless]);
    expect(withKey?.memberMapKey).toBe("wafw_members");
    expect(withoutKey).not.toHaveProperty("memberMapKey");
    expect(() => reduceMapping(keyed, "profiles")).toThrow("keeps its own member map");
  });

  it("gives the finalize plan's member map to its own mappings only", () => {
    const [planned] = distinctRequirements([signups], "profiles", []);
    expect(planned?.memberMapKey).toBe("profiles");
  });

  // 22 / Copilot overview on 5da764bc6: completeness is a marker the current code writes, never
  // inferred from which fields a record holds.
  it("parses a group C record written by the current code as whole, and one without its marker as partial", () => {
    const current = JSON.parse(requirementOf(signups, "members"));
    expect(current.format).toBe(REQUIREMENT_FORMAT);
    expect(mappingOfRequirement(JSON.stringify(current))).not.toHaveProperty("partial");
    const { format: _stripped, ...unmarked } = current;
    expect(unmarked.idStrategy).toBeDefined();
    expect(unmarked.memberMapKey).toBe("members");
    expect(mappingOfRequirement(JSON.stringify(unmarked)).partial).toBe(true);
    expect(mappingOfRequirement(JSON.stringify({ ...current, format: REQUIREMENT_FORMAT + 1 })).partial).toBe(true);
  });

  // Copilot r4562590050: format 2 records the parent each owned remap was proven to import.
  it("records ownership evidence from the run's plan, keeps a record's own, and holds format 1 as partial", () => {
    const plan: MappingPlan = { version: 1, sourceProfile: "wafw", unmappedSourcePolicy: "warn", tables: [rentals] };
    const evidenced = JSON.parse(requirementOf(rentals, "members", plan));
    const owns = (record: { fkRemaps: { targetColumn: string; owns?: string }[] }) =>
      Object.fromEntries(record.fkRemaps.map((fk) => [fk.targetColumn, fk.owns]));

    expect(REQUIREMENT_FORMAT).toBe(2);
    // A table outside group C records only its table-id parents.
    expect(owns(evidenced)).toEqual({ bike_id: "bike_inventory" });
    expect(owns(JSON.parse(requirementOf(rentals, "members")))).toEqual({ bike_id: undefined });
    expect(owns(JSON.parse(requirementOf(mappingOfRequirement(JSON.stringify(evidenced)))))).toEqual(owns(evidenced));
    const signupsRecord = JSON.parse(requirementOf(signups, "members", { ...plan, tables: [signups] }));
    expect(owns(signupsRecord)).toEqual({ user_id: "profiles" });
    expect(mappingOfRequirement(JSON.stringify({ ...signupsRecord, format: 1 })).partial).toBe(true);
  });

  // Every shape a group C record had before the marker: #2492's (`auto` stored, table-id remaps only),
  // one with no id strategy, and this branch's before the member map (whole mapping, no key).
  it.each([
    ["#2492's, with `auto` stored", { idStrategy: { kind: "auto" }, fkRemaps: [] }],
    ["one with no id strategy", { fkRemaps: [] }],
    ["one with every remap but no member map", { idStrategy: { kind: "auto" }, fkRemaps: signups.fkRemaps }],
  ])("marks a group C record %s partial, and keeps the mark through a round trip", (_name, fields) => {
    const older = JSON.stringify({
      sourceTable: "shift_signups",
      targetTable: "shift_signups",
      enabled: true,
      columns: [],
      ...fields,
    });
    const read = mappingOfRequirement(older);
    expect(read.partial).toBe(true);
    expect(read).not.toHaveProperty("format");
    const again = JSON.parse(requirementOf(read));
    expect(again).not.toHaveProperty("format");
    expect(mappingOfRequirement(JSON.stringify(again)).partial).toBe(true);
  });

  it("never marks a record outside group C partial or whole", () => {
    const read = mappingOfRequirement(JSON.stringify({ ...JSON.parse(requirementOf(rentals)), idStrategy: undefined }));
    expect(read).not.toHaveProperty("partial");
    expect(read).not.toHaveProperty("format");
  });

  it("records no member map for a table without member remaps, or one outside group C", () => {
    expect(reduceMapping({ ...signups, fkRemaps: [] }, "members")).not.toHaveProperty("memberMapKey");
    expect(reduceMapping(rentals, "members")).not.toHaveProperty("memberMapKey");
  });
});

describe("requirementOf", () => {
  it.each([
    ["a year-keyed table", rentals],
    ["a group C child", signups],
    ["a group C child with a source-column id", keyedSignups],
  ])("round-trips %s through the stored form", (_name, mapping) => {
    expect(mappingOfRequirement(requirementOf(mapping, "members"))).toEqual(reduceMapping(mapping, "members"));
  });

  it("reads a group C record from before the id strategy was kept as `auto`", () => {
    const { idStrategy: _omitted, ...older } = JSON.parse(requirementOf(signups));
    expect(mappingOfRequirement(JSON.stringify(older)).idStrategy).toEqual({ kind: "auto" });
  });

  it("refuses a mapping too large to store", () => {
    const huge = { ...rentals, sourceTable: "x".repeat(MAX_REQUIREMENT_LENGTH) };
    expect(() => requirementOf(huge)).toThrow("too large to record");
  });
});

describe("distinctRequirements", () => {
  it("drops a mapping whose requirement repeats an earlier one, whatever else differs", () => {
    const sameRule = {
      ...rentals,
      columns: [...rentals.columns, { kind: "copy" as const, sourceColumn: "a", targetColumn: "a" }],
    };
    expect(distinctRequirements([rentals], undefined, [mappingOfRequirement(requirementOf(sameRule))])).toHaveLength(1);
  });
});
