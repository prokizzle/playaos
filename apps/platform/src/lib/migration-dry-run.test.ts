import { describe, expect, it } from "vitest";

import { buildDryRunPreview, summarizeDryRun } from "./migration-dry-run";
import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import type { ValidationResult } from "./migration-mapping-validator";

function table(sourceTable: string, targetTable: string, enabled: boolean): TableMapping {
  return { sourceTable, targetTable, enabled, idStrategy: { kind: "auto" }, columns: [], fkRemaps: [] } as TableMapping;
}

function plan(tables: TableMapping[]): MappingPlan {
  return { version: 1, sourceProfile: "wafw", unmappedSourcePolicy: "warn", tables };
}

const VALIDATION: ValidationResult = { errors: [], warnings: [{ table: "profiles", column: "x", message: "dropped" }] };

describe("buildDryRunPreview", () => {
  it("classifies enabled / disabled / unmapped source tables and attributes warnings by target", () => {
    const p = plan([table("members", "profiles", true), table("shelters", "shelters", false)]);
    const counts = [
      { name: "members", count: 10 },
      { name: "shelters", count: 5 },
      { name: "legacy_listings", count: 3 },
    ];
    const validation = VALIDATION;
    const sourceNames = counts.map((c) => c.name);

    const rows = buildDryRunPreview(p, sourceNames, counts, validation);

    expect(rows).toContainEqual({
      sourceTable: "members",
      targetTable: "profiles",
      sourceRows: 10,
      willMigrate: 10,
      skipped: 0,
      warnings: 1,
      status: "migrate",
    });
    expect(rows).toContainEqual({
      sourceTable: "shelters",
      targetTable: "shelters",
      sourceRows: 5,
      willMigrate: 0,
      skipped: 5,
      warnings: 0,
      status: "skip",
    });
    // Unmapped source table → intentionally dropped.
    expect(rows).toContainEqual({
      sourceTable: "legacy_listings",
      targetTable: null,
      sourceRows: 3,
      willMigrate: 0,
      skipped: 3,
      warnings: 0,
      status: "drop",
    });
  });

  it("reports a null source count when it wasn't captured", () => {
    const p = plan([table("members", "profiles", true)]);
    const [row] = buildDryRunPreview(p, ["members"], [{ name: "members", count: null }], null);
    expect(row.sourceRows).toBeNull();
    expect(row.willMigrate).toBeNull();
  });
});

describe("summarizeDryRun", () => {
  it("totals tables by status, sums migrated rows, and counts warnings", () => {
    const p = plan([table("members", "profiles", true), table("shelters", "shelters", false)]);
    const counts = [
      { name: "members", count: 10 },
      { name: "shelters", count: 5 },
      { name: "legacy_listings", count: 3 },
    ];
    const validation = VALIDATION;

    const summary = summarizeDryRun(
      buildDryRunPreview(
        p,
        counts.map((c) => c.name),
        counts,
        validation,
      ),
    );

    expect(summary).toEqual({
      tablesMigrating: 1,
      tablesSkipped: 1,
      unsupportedTables: 1,
      totalWillMigrate: 10,
      totalWarnings: 1,
      hasUnknownCounts: false,
    });
  });

  it("flags unknown counts so the total reads as a lower bound", () => {
    const p = plan([table("members", "profiles", true)]);
    const summary = summarizeDryRun(buildDryRunPreview(p, ["members"], [{ name: "members", count: null }], null));
    expect(summary.hasUnknownCounts).toBe(true);
    expect(summary.totalWillMigrate).toBe(0);
  });
});

it("does not double count filtered payer rows or embedded contract sections", () => {
  const p = plan([
    { ...table("shelter_assignments", "shelter_assignments", true), rowTransform: "wafw_shelter_assignment" },
    { ...table("shelter_assignments", "shelter_payer_requests", true), rowTransform: "wafw_shelter_payer_request" },
    { ...table("documents", "documents", true), rowTransform: "wafw_document_content" },
  ]);
  const rows = buildDryRunPreview(
    p,
    ["shelter_assignments", "documents", "contract_sections"],
    [
      { name: "shelter_assignments", count: 10 },
      { name: "documents", count: 2 },
      { name: "contract_sections", count: 8 },
    ],
    null,
  );
  expect(rows.find((row) => row.sourceTable === "contract_sections")).toMatchObject({
    status: "migrate",
    willMigrate: 0,
  });
  expect(summarizeDryRun(rows)).toMatchObject({ totalWillMigrate: 2, hasUnknownCounts: true, unsupportedTables: 0 });
});
