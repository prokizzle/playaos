import { describe, expect, it } from "vitest";

import { buildDryRunPreview } from "./migration-dry-run";
import type { MappingPlan } from "./migration-mapping-types";
import { getWafflesMigrationReadiness } from "./waffles-migration-readiness";

const plan: MappingPlan = { version: 1, sourceProfile: "wafw", unmappedSourcePolicy: "warn", tables: [] };

describe("Waffles migration readiness", () => {
  it("flags suppression and packing left behind, including unknown counts beyond the preview cap", () => {
    const rows = buildDryRunPreview(
      plan,
      ["user_profiles", "pack_bins", "pack_bin_items", "listings"],
      [
        { name: "user_profiles", count: 971 },
        { name: "pack_bins", count: 0 },
        { name: "listings", count: 7 },
      ],
      null,
    );
    expect(getWafflesMigrationReadiness(plan, rows)).toEqual([
      expect.objectContaining({ sourceTable: "user_profiles", sourceRows: 971 }),
      expect.objectContaining({ sourceTable: "pack_bin_items", sourceRows: null }),
    ]);
  });

  it("flags disabled preservation mappings but allows a mapped table rehearsal", () => {
    const mapped: MappingPlan = {
      ...plan,
      tables: [
        {
          sourceTable: "member_packing_items",
          targetTable: "packing_list_items",
          enabled: false,
          idStrategy: { kind: "auto" },
          columns: [],
          fkRemaps: [],
        },
      ],
    };
    const rows = buildDryRunPreview(
      mapped,
      ["member_packing_items"],
      [{ name: "member_packing_items", count: 2 }],
      null,
    );
    expect(getWafflesMigrationReadiness(mapped, rows)).toHaveLength(1);
    expect(getWafflesMigrationReadiness(mapped, [{ ...rows[0], status: "migrate" }])).toEqual([]);
  });

  it("flags refund events and availability overrides when their mappings are disabled", () => {
    const disabled = (sourceTable: string, targetTable: MappingPlan["tables"][number]["targetTable"]) => ({
      sourceTable,
      targetTable,
      enabled: false,
      idStrategy: { kind: "auto" as const },
      columns: [],
      fkRemaps: [],
    });
    const mapped: MappingPlan = {
      ...plan,
      tables: [
        disabled("refund_events", "refund_events"),
        disabled("availability_overrides", "availability_overrides"),
      ],
    };
    const rows = buildDryRunPreview(
      mapped,
      ["refund_events", "availability_overrides"],
      [
        { name: "refund_events", count: 3 },
        { name: "availability_overrides", count: 5 },
      ],
      null,
    );
    expect(getWafflesMigrationReadiness(mapped, rows)).toEqual([
      expect.objectContaining({ sourceTable: "refund_events", sourceRows: 3 }),
      expect.objectContaining({ sourceTable: "availability_overrides", sourceRows: 5 }),
    ]);
  });

  it("does not infer Waffles semantics for custom imports", () => {
    const rows = buildDryRunPreview(plan, ["user_profiles"], [], null);
    expect(getWafflesMigrationReadiness({ ...plan, sourceProfile: "custom" }, rows)).toEqual([]);
  });
});
