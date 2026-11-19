// @vitest-environment node
import { describe, expect, it } from "vitest";

import { AUTH_USER_MAP_KEY } from "./migration-execute";
import {
  assertKeyOwnership,
  DEFAULT_KEY_TABLES,
  DEFAULT_MEMBER_KEY,
  keyConflicts,
  keysOf,
  memberKeyOf,
  RESERVED_KEY_PREFIXES,
} from "./migration-key-ownership";
import type { FanoutMapping, MappingPlan, TableMapping } from "./migration-mapping-types";
import { keysWriting } from "./migration-owned-references";
import {
  ORG_SOURCE_KEY,
  REQUIREMENT_KEY,
  REQUIREMENTS_RECORDED_KEY,
  SOURCE_PROJECT_KEY,
  YEAR_ATTRIBUTION_KEY,
} from "./migration-provenance";
import { RunPrerequisiteError } from "./migration-run-errors";
import { parentKeysOf } from "./migration-runner";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

const CODES_KEY = "scholarships:discount_codes";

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

/** The A1 plan: bike types written under the discount codes' key, ids kept from a source column. */
const bikeTypesUnderCodesKey = mapping({
  sourceTable: "bike_types",
  targetTable: "bike_types",
  idMapKey: CODES_KEY,
  idStrategy: { kind: "source_column", column: "c" },
});

describe("key ownership (#2512, A1)", () => {
  it("the default plan writes each of its keys for one table and conflicts with none", () => {
    const allEnabled = planOf(...WAFW_DEFAULT_PLAN.tables.map((t) => ({ ...t, enabled: true })));
    expect(keyConflicts(allEnabled)).toEqual([]);
    expect(keyConflicts(WAFW_DEFAULT_PLAN)).toEqual([]);
  });

  it("the discount codes the default plan synthesizes live under their own key", () => {
    expect(DEFAULT_KEY_TABLES.get(CODES_KEY)).toBe("discount_codes");
    expect(keysWriting("discount_codes", WAFW_DEFAULT_PLAN).has(CODES_KEY)).toBe(true);
    expect(parentKeysOf("scholarships", WAFW_DEFAULT_PLAN).discount_codes).toContain(CODES_KEY);
  });

  it("refuses a plan that reuses a default key for another table", () => {
    const plan = planOf(...WAFW_DEFAULT_PLAN.tables, bikeTypesUnderCodesKey);
    expect(keyConflicts(plan)).toEqual([
      expect.objectContaining({
        key: CODES_KEY,
        table: "bike_types",
        message: expect.stringContaining("belongs to discount_codes"),
      }),
    ]);
    expect(() => assertKeyOwnership(plan)).toThrow(RunPrerequisiteError);
    expect(() => assertKeyOwnership(plan)).toThrow(expect.objectContaining({ reason: "key_conflict" }));
  });

  it("refuses a default key reused for another table even when the default mapping is disabled or omitted", () => {
    const disabled = WAFW_DEFAULT_PLAN.tables.map((t) =>
      t.targetTable === "discount_codes" ? { ...t, enabled: false } : t,
    );
    const omitted = WAFW_DEFAULT_PLAN.tables.filter((t) => t.targetTable !== "discount_codes");
    for (const tables of [disabled, omitted])
      expect(keyConflicts(planOf(...tables, bikeTypesUnderCodesKey)).map((c) => c.key)).toEqual([CODES_KEY]);
  });

  it("refuses one key written for two target tables", () => {
    const plan = planOf(
      mapping({ sourceTable: "kit", targetTable: "bike_types", idMapKey: "shared" }),
      mapping({ sourceTable: "kit2", targetTable: "bike_inventory", idMapKey: "shared" }),
    );
    expect(keyConflicts(plan)).toEqual([
      expect.objectContaining({
        key: "shared",
        message: expect.stringContaining("one key may name rows of one table"),
      }),
    ]);
  });

  it("refuses a fan-out key shared with a main mapping of another table", () => {
    const plan = planOf(
      mapping({
        sourceTable: "kit",
        targetTable: "bike_types",
        fanouts: [{ targetTable: "bike_inventory", columns: [] } as unknown as FanoutMapping],
      }),
      mapping({ sourceTable: "kit2", targetTable: "shifts", idMapKey: "fanout:bike_inventory" }),
    );
    expect(keyConflicts(plan).map((c) => c.key)).toContain("fanout:bike_inventory");
  });

  it("two mappings of one table may share a key", () => {
    const plan = planOf(
      mapping({ sourceTable: "a", targetTable: "bike_types", idMapKey: "kit" }),
      mapping({ sourceTable: "b", targetTable: "bike_types", idMapKey: "kit" }),
    );
    expect(keyConflicts(plan)).toEqual([]);
  });

  it("a disabled mapping mints no key and conflicts with none", () => {
    const disabled = { ...bikeTypesUnderCodesKey, targetTable: "discount_codes" as const, enabled: false };
    const plan = planOf(
      { ...bikeTypesUnderCodesKey, enabled: false },
      { ...disabled, idMapKey: "codes-from-bikes", sourceTable: "bikes_src" },
    );
    expect(keyConflicts(plan)).toEqual([]);
    expect(keysWriting("discount_codes", plan).has("codes-from-bikes")).toBe(false);
    expect(keysWriting("bike_types", plan).has(CODES_KEY)).toBe(false);
  });

  it("refuses a reserved key", () => {
    const plan = planOf(mapping({ targetTable: "bike_types", idMapKey: "migration:mine" }));
    expect(keyConflicts(plan)).toEqual([
      expect.objectContaining({ key: "migration:mine", message: expect.stringContaining("reserved") }),
    ]);
  });

  it("every key the importer writes for itself starts with a reserved prefix", () => {
    const own = [
      SOURCE_PROJECT_KEY,
      ORG_SOURCE_KEY,
      YEAR_ATTRIBUTION_KEY,
      REQUIREMENT_KEY,
      REQUIREMENTS_RECORDED_KEY,
      AUTH_USER_MAP_KEY,
    ];
    for (const key of own)
      expect(
        RESERVED_KEY_PREFIXES.some((p) => key.startsWith(p)),
        key,
      ).toBe(true);
  });

  it("keysOf lists a mapping's own key and its fan-out keys", () => {
    expect(keysOf(mapping({ sourceTable: "s", targetTable: "bike_types" }))).toEqual([["s", "bike_types"]]);
  });
});

describe("memberKeyOf (#2512 member map)", () => {
  const profiles = (table: Partial<TableMapping> = {}) => mapping({ targetTable: "profiles", ...table });

  it("is the id-map key of the plan's profiles mapping, not its source table", () => {
    expect(memberKeyOf(planOf(profiles({ sourceTable: "members", idMapKey: "P" })))).toBe("P");
    expect(memberKeyOf(planOf(profiles({ sourceTable: "members" })))).toBe("members");
  });

  it("is the key of a disabled profiles mapping too: members imported earlier resolve through it", () => {
    expect(memberKeyOf(planOf(profiles({ sourceTable: "members", enabled: false })))).toBe("members");
  });

  it("is the default profiles key when the plan maps no profiles", () => {
    expect(DEFAULT_KEY_TABLES.get(DEFAULT_MEMBER_KEY)).toBe("profiles");
    expect(memberKeyOf(planOf(mapping({ targetTable: "bike_types" })))).toBe(DEFAULT_MEMBER_KEY);
  });

  it("is undefined when two mappings produce profiles, enabled or not", () => {
    const plan = planOf(profiles({ sourceTable: "members", enabled: false }), profiles({ sourceTable: "people" }));
    expect(memberKeyOf(plan)).toBeUndefined();
  });
});

describe("keyConflicts — one profiles producer per plan (#2512)", () => {
  it("refuses two profiles mappings, a disabled one included", () => {
    const plan = planOf(
      mapping({ targetTable: "profiles", sourceTable: "members", enabled: false }),
      mapping({ targetTable: "profiles", sourceTable: "people" }),
    );

    expect(keyConflicts(plan)).toContainEqual({
      key: "members",
      table: "profiles",
      message:
        "profiles is mapped from members and people; members resolve through one member map, so keep one profiles mapping",
    });
    expect(() => assertKeyOwnership(plan)).toThrow(RunPrerequisiteError);
  });

  it("accepts the default plan's single profiles mapping", () => {
    expect(keyConflicts(WAFW_DEFAULT_PLAN)).toEqual([]);
  });
});
