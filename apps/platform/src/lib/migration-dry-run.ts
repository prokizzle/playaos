/**
 * Builds the read-only dry-run preview for the inspect step (PLA-205) — purely from state the
 * earlier steps already captured: the {@link MappingPlan} (map-fields), the per-table source row
 * counts (connect), and the plan's {@link ValidationResult} warnings (map-fields). No source is
 * re-queried here; deeper integrity sampling + auth-match counts land with the execute slice.
 */

import type { MappingPlan } from "./migration-mapping-types";
import type { ValidationResult } from "./migration-mapping-validator";
import type { SourceTableCount } from "./migration-types";

/** `migrate` = enabled mapping; `skip` = disabled mapping; `drop` = no PlayaOS equivalent. */
export type DryRunStatus = "migrate" | "skip" | "drop";

export interface DryRunRow {
  sourceTable: string;
  /** Null for a source table with no PlayaOS mapping (intentionally dropped). */
  targetTable: string | null;
  /** Null when the count wasn't captured (truncated preview) or couldn't be read. */
  sourceRows: number | null;
  /** Estimated rows written: the source count when enabled, 0 when disabled, null when count unknown. */
  willMigrate: number | null;
  /** Rows left behind: the source count when disabled/dropped, 0 when migrating, null when count unknown. */
  skipped: number | null;
  warnings: number;
  status: DryRunStatus;
}

export interface DryRunSummary {
  tablesMigrating: number;
  tablesSkipped: number;
  unsupportedTables: number;
  totalWillMigrate: number;
  totalWarnings: number;
  /** True when an enabled table's source count is unknown, so totals are a lower bound. */
  hasUnknownCounts: boolean;
}

export function buildDryRunPreview(
  plan: MappingPlan,
  /** Every discovered source table (from the captured schema), so unmapped tables beyond the
   *  connect-step count cap are still surfaced as dropped. */
  sourceTableNames: string[],
  /** Row counts, capped by the connect preview — a table absent here has an unknown count. */
  counts: SourceTableCount[],
  validation: ValidationResult | null,
): DryRunRow[] {
  const countOf = new Map(counts.map((c) => [c.name, c.count]));
  const warningsByTarget = new Map<string, number>();
  for (const w of validation?.warnings ?? []) {
    warningsByTarget.set(w.table, (warningsByTarget.get(w.table) ?? 0) + 1);
  }
  const mappedSources = new Set(plan.tables.map((t) => t.sourceTable));

  const rows: DryRunRow[] = plan.tables.map((t) => {
    const sourceRows = countOf.get(t.sourceTable) ?? null;
    return {
      sourceTable: t.sourceTable,
      targetTable: t.targetTable,
      sourceRows,
      willMigrate: t.enabled
        ? t.rowTransform?.startsWith("wafw_shelter_") || t.targetTable === "packing_item_placements"
          ? null
          : sourceRows
        : 0,
      skipped: t.enabled ? 0 : sourceRows,
      warnings: warningsByTarget.get(t.targetTable) ?? 0,
      status: t.enabled ? "migrate" : "skip",
    };
  });

  const sectionsMapping = plan.tables.find((table) => table.enabled && table.rowTransform === "wafw_document_content");
  if (sectionsMapping && sourceTableNames.includes("contract_sections")) {
    mappedSources.add("contract_sections");
    rows.push({
      sourceTable: "contract_sections",
      targetTable: "documents",
      sourceRows: countOf.get("contract_sections") ?? null,
      willMigrate: 0,
      skipped: 0,
      warnings: 0,
      status: "migrate",
    });
  }

  // Source tables with no mapping are intentionally dropped — surface every one (full schema, not
  // the capped count preview) so the count of unsupported tables isn't under-reported.
  for (const name of sourceTableNames) {
    if (!mappedSources.has(name)) {
      const sourceRows = countOf.get(name) ?? null;
      rows.push({
        sourceTable: name,
        targetTable: null,
        sourceRows,
        willMigrate: 0,
        skipped: sourceRows,
        warnings: 0,
        status: "drop",
      });
    }
  }

  return rows;
}

export function summarizeDryRun(rows: DryRunRow[]): DryRunSummary {
  let tablesMigrating = 0;
  let tablesSkipped = 0;
  let unsupportedTables = 0;
  let totalWillMigrate = 0;
  let totalWarnings = 0;
  let hasUnknownCounts = false;

  for (const r of rows) {
    totalWarnings += r.warnings;
    if (r.status === "drop") {
      unsupportedTables++;
    } else if (r.status === "skip") {
      tablesSkipped++;
    } else {
      tablesMigrating++;
      if (r.willMigrate === null) hasUnknownCounts = true;
      else totalWillMigrate += r.willMigrate;
    }
  }

  return { tablesMigrating, tablesSkipped, unsupportedTables, totalWillMigrate, totalWarnings, hasUnknownCounts };
}
