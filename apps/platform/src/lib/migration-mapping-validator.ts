/**
 * Validates a {@link MappingPlan} against the live PlayaOS target schema + the captured source
 * schema (PLA-834). This is the construction boundary the operator-editable plan needs: it blocks
 * advancing past the map-fields step on a hard error and surfaces warnings in the dry-run summary.
 *
 * Hard errors (block): a required (NOT NULL, no default, non-generated) target column with no
 * mapping and no same-name source to auto-copy; a mapping that writes to a GENERATED column
 * (e.g. profiles.name); a write to a column that doesn't exist on the target; a column written
 * twice. Warnings: extra source columns that will be dropped (per the unmapped-source policy).
 */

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
} from "@playa-os/db/schema"; // schema-only subpath — avoids pulling the postgres client into the bundle
import { getTableColumns } from "drizzle-orm";

import type {
  ColumnMapping,
  FanoutMapping,
  MappingPlan,
  TableMapping,
  TargetTableName,
} from "./migration-mapping-types";
import type { SourceTableSchema } from "./migration-types";

export interface ValidationIssue {
  table: TargetTableName;
  column?: string;
  message: string;
}

export interface ValidationResult {
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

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
} as const satisfies Record<TargetTableName, unknown>;

interface ColumnMeta {
  all: Set<string>;
  /** NOT NULL, no default, not generated (the PK `id` is handled via idStrategy). */
  required: Set<string>;
  generated: Set<string>;
}

function columnMeta(target: TargetTableName): ColumnMeta {
  const all = new Set<string>();
  const required = new Set<string>();
  const generated = new Set<string>();
  for (const c of Object.values(getTableColumns(TABLE_OBJECTS[target]))) {
    all.add(c.name);
    const isGenerated = (c as { generated?: unknown }).generated != null;
    if (isGenerated) generated.add(c.name);
    if (c.notNull && !c.hasDefault && !isGenerated) required.add(c.name);
  }
  return { all, required, generated };
}

function columnTargets(c: ColumnMapping): string[] {
  if (c.kind === "split") return c.targetColumns;
  if (c.kind === "drop") return [];
  return [c.targetColumn];
}

function columnSource(c: ColumnMapping): string | null {
  return c.kind === "rename" || c.kind === "copy" || c.kind === "split" || c.kind === "drop" ? c.sourceColumn : null;
}

/** Validate the target side of a written-column set against a table's metadata. */
function checkTargets(
  table: TargetTableName,
  written: string[],
  meta: ColumnMeta,
  errors: ValidationIssue[],
): Set<string> {
  const seen = new Set<string>();
  for (const col of written) {
    if (!meta.all.has(col)) {
      errors.push({ table, column: col, message: `"${col}" is not a column of "${table}"` });
    }
    if (meta.generated.has(col)) {
      errors.push({ table, column: col, message: `"${col}" is a generated column and must not be written` });
    }
    if (seen.has(col)) {
      errors.push({ table, column: col, message: `"${col}" is written by more than one mapping` });
    }
    seen.add(col);
  }
  return seen;
}

function validateFanout(fan: FanoutMapping, errors: ValidationIssue[]): void {
  const meta = columnMeta(fan.targetTable);
  const written = [fan.parentUserIdColumn, fan.yearColumn, ...fan.columns.flatMap(columnTargets)];
  const writtenSet = checkTargets(fan.targetTable, written, meta, errors);
  for (const req of meta.required) {
    if (!writtenSet.has(req)) {
      errors.push({
        table: fan.targetTable,
        column: req,
        message: `required column "${req}" has no mapping (fan-out)`,
      });
    }
  }
}

function validateTableMapping(
  t: TableMapping,
  planPolicy: MappingPlan["unmappedSourcePolicy"],
  sourceCols: Map<string, Set<string>>,
  errors: ValidationIssue[],
  warnings: ValidationIssue[],
): void {
  const meta = columnMeta(t.targetTable);

  const written = [...t.columns.flatMap(columnTargets), ...t.fkRemaps.map((fk) => fk.targetColumn)];
  // A source_column / remap_table id strategy supplies the PK `id`.
  if (t.idStrategy.kind === "source_column" || t.idStrategy.kind === "remap_table") written.push("id");
  const writtenSet = checkTargets(t.targetTable, written, meta, errors);

  const source = sourceCols.get(t.sourceTable);
  // Required coverage: satisfied by an explicit write OR a same-name source column (auto-copied).
  for (const req of meta.required) {
    if (!writtenSet.has(req) && !source?.has(req)) {
      errors.push({ table: t.targetTable, column: req, message: `required column "${req}" has no mapping` });
    }
  }

  // Extra source columns: present in the source, not explicitly consumed, and with no same-name
  // target to auto-copy into — these will be dropped, per the policy.
  if (source) {
    const consumed = new Set<string>();
    for (const c of t.columns) {
      const s = columnSource(c);
      if (s) consumed.add(s);
    }
    for (const fk of t.fkRemaps) consumed.add(fk.sourceColumn);
    for (const fan of t.fanouts ?? []) consumed.add(fan.sourceColumn);
    if (t.idStrategy.kind === "source_column") consumed.add(t.idStrategy.column);

    const policy = t.unmappedSourcePolicy ?? planPolicy;
    if (policy !== "drop") {
      for (const s of source) {
        // A same-name target auto-copies the column — but only if it exists, isn't GENERATED, and
        // isn't already written explicitly. Otherwise the source column is effectively dropped.
        const autoCopiable = meta.all.has(s) && !meta.generated.has(s) && !writtenSet.has(s);
        if (!consumed.has(s) && !autoCopiable) {
          const issue: ValidationIssue = {
            table: t.targetTable,
            column: s,
            message: `source column "${s}" will be dropped`,
          };
          if (policy === "fail") errors.push(issue);
          else warnings.push(issue);
        }
      }
    }
  }

  for (const fan of t.fanouts ?? []) validateFanout(fan, errors);
}

export function validateMappingPlan(plan: MappingPlan, sourceSchemas: SourceTableSchema[]): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const sourceCols = new Map(sourceSchemas.map((s) => [s.name, new Set(s.columns.map((c) => c.name))]));

  for (const t of plan.tables) {
    if (!t.enabled) continue;
    validateTableMapping(t, plan.unmappedSourcePolicy, sourceCols, errors, warnings);
  }
  return { errors, warnings };
}
