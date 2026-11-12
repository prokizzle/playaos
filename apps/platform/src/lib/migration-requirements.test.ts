// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { TableMapping } from "./migration-mapping-types";
import {
  distinctRequirements,
  MAX_REQUIREMENT_LENGTH,
  mappingOfRequirement,
  reduceMapping,
  requirementOf,
} from "./migration-requirements";

const signups: TableMapping = {
  sourceTable: "shift_signups",
  targetTable: "shift_signups",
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
      sourceColumn: "shift_id",
      targetColumn: "shift_id",
      resolveVia: "table_id",
      mapKey: "shifts",
      onUnresolved: "fail",
    },
  ],
};

describe("reduceMapping", () => {
  it("keeps only what decides a row's year and selection: year columns and table-id parents", () => {
    expect(reduceMapping(signups)).toEqual({
      sourceTable: "shift_signups",
      targetTable: "shift_signups",
      enabled: true,
      idStrategy: { kind: "auto" },
      columns: [{ kind: "drop", sourceColumn: "year", reason: "test" }],
      fkRemaps: [
        {
          sourceColumn: "shift_id",
          targetColumn: "shift_id",
          resolveVia: "table_id",
          mapKey: "shifts",
          onUnresolved: "fail",
        },
      ],
    });
  });
});

describe("requirementOf", () => {
  it("round-trips through the stored form", () => {
    expect(mappingOfRequirement(requirementOf(signups))).toEqual(reduceMapping(signups));
  });

  it("refuses a mapping too large to store", () => {
    const huge = { ...signups, sourceTable: "x".repeat(MAX_REQUIREMENT_LENGTH) };
    expect(() => requirementOf(huge)).toThrow("too large to record");
  });
});

describe("distinctRequirements", () => {
  it("drops a mapping whose requirement repeats an earlier one, whatever else differs", () => {
    const sameRule = {
      ...signups,
      columns: [...signups.columns, { kind: "copy" as const, sourceColumn: "a", targetColumn: "a" }],
    };
    expect(distinctRequirements([signups, sameRule])).toHaveLength(1);
  });
});
