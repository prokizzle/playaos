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

import { keyConflicts } from "./migration-key-ownership";
import type {
  ColumnMapping,
  FanoutMapping,
  MappingPlan,
  TableMapping,
  TargetTableName,
} from "./migration-mapping-types";
import { autoCopyTargets, columnTargets, unownedReferences } from "./migration-owned-references";
import { foreignKeyColumns, type TargetColumnMeta, targetColumnMeta } from "./migration-target-schema";
import { requirePayerRequestYear } from "./migration-transforms";
import type { SourceTableSchema } from "./migration-types";
import { EVENT_COLUMNS, ownsEventColumn } from "./migration-year-event";

export interface ValidationIssue {
  table: TargetTableName;
  column?: string;
  message: string;
}

export interface ValidationResult {
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

function columnSource(c: ColumnMapping): string | null {
  return c.kind === "rename" || c.kind === "copy" || c.kind === "split" || c.kind === "value_map" || c.kind === "drop"
    ? c.sourceColumn
    : null;
}

/** Validate the target side of a written-column set against a table's metadata. */
function checkTargets(
  table: TargetTableName,
  written: string[],
  meta: TargetColumnMeta,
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
  if (["containers", "packing_item_placements", "personal_items", "packing_item_status"].includes(fan.targetTable)) {
    errors.push({
      table: fan.targetTable,
      message: "Global packing targets require their dedicated ownership resolver, not a tenant fan-out",
    });
    return;
  }
  // Widget rows need year attribution and the event-checked writer, which only the main table has.
  if (fan.targetTable === "givebutter_widgets") {
    errors.push({ table: fan.targetTable, message: "Givebutter widgets cannot be written by a fan-out" });
    return;
  }
  // A fan-out onto a table whose event the importer owns is attributed on its year like a main row
  // (the runner's writeFanoutEventRows), so it may not map the event either.
  if (
    ownsEventColumn(fan.targetTable) &&
    fan.columns.some(
      (c) =>
        EVENT_COLUMNS.includes(columnSource(c) ?? "") || columnTargets(c).some((col) => EVENT_COLUMNS.includes(col)),
    )
  )
    errors.push({
      table: fan.targetTable,
      column: "event_id",
      message: "event_id is set by the importer from the camp year; remove its mapping (fan-out)",
    });
  // A fan-out column is copied from the parent's source row with no FK remap and no existence check,
  // so a foreign key it set could name a row the target does not have (rolling the fan-out back) or
  // the wrong one. Only the parent and the org stamp may be set. `fee_tier_id` is left to
  // `unownedReferences`, which refuses it as a reference to an imported parent: the fee tier lookup
  // accepts any tier of the org, so a copied source id that happened to exist would move the row's event.
  const checkedReferences = new Set([fan.parentUserIdColumn, "org_id", "fee_tier_id"]);
  const references = new Set(foreignKeyColumns(fan.targetTable));
  for (const column of fan.columns.flatMap(columnTargets))
    if (references.has(column) && !checkedReferences.has(column))
      errors.push({
        table: fan.targetTable,
        column,
        message: `${column} references another table, which a fan-out cannot remap; import it as its own table (fan-out)`,
      });
  const meta = targetColumnMeta(fan.targetTable);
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
  const meta = targetColumnMeta(t.targetTable);
  const autoCopy = autoCopyTargets(t);
  if (t.rowTransform) {
    const expected = {
      wafw_shelter_assignment: "shelter_assignments",
      wafw_shelter_payer_request: "shelter_payer_requests",
      wafw_document_content: "documents",
      wafw_contract_template: "app_config",
      wafw_base_dues_provider: "givebutter_tier_mappings",
      wafw_scholarship_discount_code: "discount_codes",
      wafw_refund_event: "refund_events",
      wafw_calendar_feed_token: "profile_calendar_feed_tokens",
    }[t.rowTransform];
    if (t.targetTable !== expected)
      errors.push({ table: t.targetTable, message: "row transform is incompatible with target table" });
  }
  if (t.rowTransform === "wafw_base_dues_provider") {
    // The target tier is resolved at run time through the fee_tiers id-map for the operator's camp year.
    try {
      requirePayerRequestYear(t.campYear);
    } catch {
      errors.push({
        table: t.targetTable,
        message: "Select the source camp year the base dues Givebutter selection belongs to",
      });
    }
    if (t.columns.some((c) => columnTargets(c).includes("fee_tier_id")))
      errors.push({
        table: t.targetTable,
        column: "fee_tier_id",
        message: "fee_tier_id is resolved from the imported base dues fee tier; remove the explicit mapping",
      });
  }
  if (t.rowTransform === "wafw_shelter_payer_request") {
    if (!t.idMapKey || t.idMapKey === t.sourceTable)
      errors.push({ table: t.targetTable, message: "payer requests require a distinct idMapKey" });
    const year = t.columns.find((column) => column.kind === "constant" && column.targetColumn === "year");
    try {
      requirePayerRequestYear(year?.kind === "constant" ? year.value : undefined);
    } catch {
      errors.push({
        table: t.targetTable,
        column: "year",
        message: "Select the explicit source camp year as a constant for pending payer requests",
      });
    }
  }

  // The runner refuses this too (assertNoEventMapping); here it blocks the map-fields step.
  if (
    ownsEventColumn(t.targetTable) &&
    (t.columns.some(
      (c) =>
        EVENT_COLUMNS.includes(columnSource(c) ?? "") || columnTargets(c).some((col) => EVENT_COLUMNS.includes(col)),
    ) ||
      t.fkRemaps.some((fk) => EVENT_COLUMNS.includes(fk.sourceColumn) || EVENT_COLUMNS.includes(fk.targetColumn)))
  )
    errors.push({
      table: t.targetTable,
      column: "event_id",
      message: "event_id is set by the importer from the camp year; remove its mapping",
    });

  // A `table_id` remap can only resolve through a named id-map; a missing mapKey silently skips rows.
  for (const fk of t.fkRemaps) {
    if (fk.resolveVia === "table_id" && !fk.mapKey) {
      errors.push({
        table: t.targetTable,
        column: fk.targetColumn,
        message: `table_id remap for "${fk.targetColumn}" is missing mapKey`,
      });
    }
  }

  const written = [...t.columns.flatMap(columnTargets), ...t.fkRemaps.map((fk) => fk.targetColumn)];
  if (["containers", "packing_item_placements", "personal_items", "packing_item_status"].includes(t.targetTable)) {
    written.push("supabase_user_id");
    if (t.targetTable === "packing_item_placements") written.push("slug", "container_id");
    if (t.targetTable === "personal_items") written.push("category", "name");
    if (t.targetTable === "packing_item_status") written.push("slug", "year", "status");
    if (t.idStrategy.kind !== "auto" || t.fkRemaps.length || t.fanouts?.length)
      errors.push({
        table: t.targetTable,
        message: "Global packing requires generated ids and the supported ownership resolver",
      });
  }
  // The base-dues transform supplies fee_tier_id itself (resolved through the fee_tiers id-map).
  if (t.rowTransform === "wafw_base_dues_provider") written.push("fee_tier_id");
  // A source_column / remap_table / auth_provisioned id strategy supplies the PK `id`.
  if (
    t.idStrategy.kind === "source_column" ||
    t.idStrategy.kind === "remap_table" ||
    t.idStrategy.kind === "auth_provisioned"
  ) {
    written.push("id");
  }
  const writtenSet = checkTargets(t.targetTable, written, meta, errors);

  const source = sourceCols.get(t.sourceTable);
  // Required coverage: satisfied by an explicit write OR a same-name source column (auto-copied).
  for (const req of meta.required) {
    if (!writtenSet.has(req) && !(autoCopy.has(req) && source?.has(req))) {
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
    if (t.idStrategy.kind === "source_column" || t.idStrategy.kind === "auth_provisioned") {
      consumed.add(t.idStrategy.column);
    }

    const policy = t.unmappedSourcePolicy ?? planPolicy;
    if (policy !== "drop") {
      for (const s of source) {
        // A same-name target auto-copies the column — but only if it exists, isn't GENERATED, and
        // isn't already written explicitly. Otherwise the source column is effectively dropped.
        const autoCopiable = autoCopy.has(s) && !writtenSet.has(s);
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
  // The runner refuses the same plans (`assertOwnedReferences`), whatever path calls it.
  for (const { table, column, message } of unownedReferences(plan)) errors.push({ table, column, message });
  // The runner refuses these too (`assertKeyOwnership`): one id-map key names rows of one table only.
  for (const { table, message } of keyConflicts(plan)) errors.push({ table, message });
  return { errors, warnings };
}
