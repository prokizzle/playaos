/**
 * A reference to an imported parent must come through that parent's own import (#2512, Copilot
 * overview on ce7fc1c53).
 *
 * A column whose foreign key names another importer target ({@link ownedReferenceColumns}) holds the
 * parent's TARGET id. The writer checks only that such an id exists in the org (`REFERENCED_PARENTS`,
 * the group C parent check, the fee tier lookup), and a wrong id that exists passes: a scholarship
 * set to an unrelated discount code would link `(org, event, code)` in `discount_code_events`, which
 * enables that code for the event's payments. So the plan may write such a column only with an FK
 * remap that resolves through the parent's own import:
 *
 * - `table_id` through a key that writes the parent table ({@link keysWriting}): the id-map key of a
 *   mapping, in this plan or the default plan, whose target is the parent, or of a fan-out onto it.
 * - `member_id_to_profile_id` for a reference to `profiles`, while the plan has one member map
 *   (`memberKeyOf`): two profiles mappings leave no single key the members resolve through. The run
 *   also checks that key names profiles (`memberKeyFor`).
 *
 * A copy, rename, split, constant, generated value or value map onto it is refused, and so is a
 * fan-out column onto it (a fan-out cannot remap). A same-name source column never auto-copies into
 * it ({@link autoCopyTargets}), except one its row transform declares it resolved through an id map
 * ({@link TRANSFORM_OWNED_WRITES}).
 *
 * The runner refuses a plan that breaks this before anything is written ({@link assertOwnedReferences}),
 * whatever path called it, and the wizard's validator reports the same issues.
 *
 * Every column is compared by the DB name the writer inserts it under (`canonicalColumnFor`), so a
 * property-form alias (`feeTierId`) is held to its column's rule. A plan may not use an alias at all
 * ({@link aliasedColumnWrites}): the writer lets the alias win over the DB name, so one would override
 * a value the importer sets, such as a remap's target id, the event, or a fan-out's parent.
 *
 * Finalize reads a recorded requirement without the plan its remap keys name, so the run records, on
 * each owned remap, the parent its key was proven to import ({@link remapOwner}), and finalize trusts
 * only that ({@link unprovenRemaps}).
 */

import { memberKeyOf } from "./migration-key-ownership";
import type { ColumnMapping, FkRemap, MappingPlan, TableMapping, TargetTableName } from "./migration-mapping-types";
import { RunPrerequisiteError } from "./migration-run-errors";
import { canonicalColumnFor, ownedReferenceColumns, targetColumnMeta } from "./migration-target-schema";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

/** A plan write onto a reference to an imported parent that does not come through its import. */
export interface UnownedReference {
  table: TargetTableName;
  column: string;
  parent: TargetTableName;
  message: string;
}

type RowTransform = NonNullable<TableMapping["rowTransform"]>;

/**
 * The references to an imported parent each row transform puts on the source row itself, resolved
 * through an id map, by its target table, so they reach the target by same-name auto-copy. Every other
 * reference stays out of a mapping's auto-copy, whatever its transform. A transform that put a raw
 * source id on such a column would be a defect, not an entry here.
 *
 * - `wafw_base_dues_provider`: `givebutter_tier_mappings.fee_tier_id`, the operator's camp year's base
 *   tier through the `fee_tiers` id map (`prepareBaseDuesProvider`).
 */
export const TRANSFORM_OWNED_WRITES: Readonly<
  Partial<Record<RowTransform, { target: TargetTableName; columns: readonly string[] }>>
> = {
  wafw_base_dues_provider: { target: "givebutter_tier_mappings", columns: ["fee_tier_id"] },
};

/**
 * The columns a same-name source column of `mapping` may auto-copy into: the target's non-generated
 * columns, less the references to an imported parent its row transform does not declare.
 */
export function autoCopyTargets(mapping: Pick<TableMapping, "targetTable" | "rowTransform">): Set<string> {
  const owned = ownedReferenceColumns(mapping.targetTable);
  const declared = mapping.rowTransform ? TRANSFORM_OWNED_WRITES[mapping.rowTransform] : undefined;
  const allowed = new Set(declared?.target === mapping.targetTable ? declared.columns : []);
  return new Set(
    [...targetColumnMeta(mapping.targetTable).autoCopyable].filter((c) => !owned.has(c) || allowed.has(c)),
  );
}

/** The target columns a column mapping writes. */
export function columnTargets(c: ColumnMapping): string[] {
  if (c.kind === "split") return c.targetColumns;
  if (c.kind === "drop") return [];
  return [c.targetColumn];
}

/** A mapping's id-map key: `mapKeyOf` in `migration-provenance.ts`, kept here so the wizard can import it. */
const keyOf = (mapping: TableMapping): string => mapping.idMapKey ?? mapping.sourceTable;
/** A fan-out's id-map key: `fanoutKey` in `migration-camp-year-steps.ts`. */
const fanoutKeyOf = (targetTable: TargetTableName): string => `fanout:${targetTable}`;

/**
 * The id-map keys whose entries name rows of `parent`: every enabled mapping of `plan` that targets
 * it, every mapping of the default plan that does, enabled or not (an earlier import may have filled
 * it), and every fan-out onto it. A disabled mapping of `plan` writes nothing, so it adds no key.
 * Each key names rows of one table only (`assertKeyOwnership`), so these keys hold `parent` rows alone.
 */
export function keysWriting(parent: TargetTableName, plan: MappingPlan): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const mapping of [...plan.tables.filter((t) => t.enabled), ...WAFW_DEFAULT_PLAN.tables]) {
    if (mapping.targetTable === parent) keys.add(keyOf(mapping));
    for (const fanout of mapping.fanouts ?? []) if (fanout.targetTable === parent) keys.add(fanoutKeyOf(parent));
  }
  return keys;
}

function resolvesThroughParent(fk: FkRemap, parent: TargetTableName, plan: MappingPlan): boolean {
  if (fk.resolveVia === "member_id_to_profile_id") return parent === "profiles" && memberKeyOf(plan) !== undefined;
  return fk.mapKey !== undefined && keysWriting(parent, plan).has(fk.mapKey);
}

const howToResolve = (parent: TargetTableName) =>
  parent === "profiles"
    ? "resolve it through the member map or a table_id remap through a key that imports profiles"
    : `resolve it with a table_id remap through a key that imports ${parent}`;

/**
 * The writes in `mapping` onto a reference to an imported parent that no plan could make owned: a
 * column mapping or a fan-out column onto it. Read from the mapping alone, so finalize can apply it to
 * a recorded requirement (`underArchivedParent`), which does not carry the plan its remap keys name.
 */
export function unownedColumnWrites(
  mapping: Pick<TableMapping, "targetTable" | "columns" | "fanouts">,
): UnownedReference[] {
  const issues: UnownedReference[] = [];
  const table = mapping.targetTable;
  const owned = ownedReferenceColumns(table);
  for (const c of mapping.columns)
    for (const column of columnTargets(c)) {
      const parent = owned.get(canonicalColumnFor(table, column));
      if (parent)
        issues.push({
          table,
          column,
          parent,
          message: `${column} names a ${parent} row, so a ${c.kind} mapping cannot set it; ${howToResolve(parent)}`,
        });
    }
  for (const fanout of mapping.fanouts ?? []) {
    const fanoutOwned = ownedReferenceColumns(fanout.targetTable);
    const canonical = (column: string) => canonicalColumnFor(fanout.targetTable, column);
    const parentColumn = canonical(fanout.parentUserIdColumn);
    // A recorded requirement's fan-out may not carry its columns.
    for (const c of fanout.columns ?? [])
      for (const column of columnTargets(c)) {
        const parent = fanoutOwned.get(canonical(column));
        if (parent && canonical(column) !== parentColumn)
          issues.push({
            table: fanout.targetTable,
            column,
            parent,
            message: `${column} names a ${parent} row, which a fan-out cannot remap; import ${fanout.targetTable} as its own table (fan-out)`,
          });
      }
  }
  return issues;
}

/** Every write in `plan`'s enabled mappings onto a reference to an imported parent that is not owned. */
export function unownedReferences(plan: MappingPlan): UnownedReference[] {
  const issues: UnownedReference[] = [];
  for (const mapping of plan.tables.filter((t) => t.enabled)) {
    issues.push(...unownedColumnWrites(mapping));
    const owned = ownedReferenceColumns(mapping.targetTable);
    for (const fk of mapping.fkRemaps) {
      const parent = owned.get(canonicalColumnFor(mapping.targetTable, fk.targetColumn));
      if (parent && !resolvesThroughParent(fk, parent, plan))
        issues.push({
          table: mapping.targetTable,
          column: fk.targetColumn,
          parent,
          message: `${fk.targetColumn} names a ${parent} row, but its remap does not go through ${parent}'s import (${fk.mapKey ? `key "${fk.mapKey}"` : fk.resolveVia}); ${howToResolve(parent)}`,
        });
    }
  }
  return issues;
}

/**
 * Refuse `plan` when it writes a reference to an imported parent other than through that parent's
 * import ({@link unownedReferences}). Call before anything is written: the defect is the same for
 * every row, so skipping rows would hide it.
 */
export function assertOwnedReferences(plan: MappingPlan): void {
  const issues = unownedReferences(plan);
  if (issues.length === 0) return;
  const lines = issues.map((i) => `${i.table}.${i.column}: ${i.message}`).join("; ");
  throw new RunPrerequisiteError("reference_unowned", `${lines}. Nothing was imported. Fix the mapping and run again.`);
}

/** A plan write of a target column under a name other than its DB name. */
export interface AliasedColumn {
  table: TargetTableName;
  column: string;
  canonical: string;
  message: string;
}

/**
 * Every target column `mapping` names by a property-form alias rather than its DB name: in a column
 * mapping, an FK remap, or a fan-out (its columns, parent and year columns). The writer keeps the
 * alias over the DB name (`canonicalTargetRow`), so an alias would override the value the importer sets
 * under the DB name; the default plan uses DB names only.
 */
export function aliasedColumnWrites(
  mapping: Pick<TableMapping, "targetTable" | "columns" | "fkRemaps" | "fanouts">,
): AliasedColumn[] {
  const issues: AliasedColumn[] = [];
  const check = (table: TargetTableName, column: string) => {
    const canonical = canonicalColumnFor(table, column);
    if (canonical !== column)
      issues.push({
        table,
        column,
        canonical,
        message: `${column} is an alias of ${canonical}; write it as ${canonical}`,
      });
  };
  for (const column of mapping.columns.flatMap(columnTargets)) check(mapping.targetTable, column);
  for (const fk of mapping.fkRemaps) check(mapping.targetTable, fk.targetColumn);
  for (const fanout of mapping.fanouts ?? [])
    for (const column of [
      fanout.parentUserIdColumn,
      fanout.yearColumn,
      ...(fanout.columns ?? []).flatMap(columnTargets),
    ])
      check(fanout.targetTable, column);
  return issues;
}

/** Refuse `plan` when an enabled mapping names a target column by an alias ({@link aliasedColumnWrites}). */
export function assertCanonicalColumns(plan: MappingPlan): void {
  const issues = plan.tables.filter((t) => t.enabled).flatMap(aliasedColumnWrites);
  if (issues.length === 0) return;
  const lines = issues.map((i) => `${i.table}.${i.column}: ${i.message}`).join("; ");
  throw new RunPrerequisiteError("column_aliased", `${lines}. Nothing was imported. Fix the mapping and run again.`);
}

/**
 * The parent `fk` of `table` is proven to resolve through in `plan`, or undefined when its column names
 * no imported parent or its remap does not go through that parent's import. The run records it on the
 * remap of each requirement it stores, as the ownership evidence finalize reads ({@link unprovenRemaps}).
 */
export function remapOwner(fk: FkRemap, table: TargetTableName, plan: MappingPlan): TargetTableName | undefined {
  const parent = ownedReferenceColumns(table).get(canonicalColumnFor(table, fk.targetColumn));
  return parent && resolvesThroughParent(fk, parent, plan) ? parent : undefined;
}

/** An FK remap as a requirement records it: with the parent its run proved its key imports. */
export type RecordedFkRemap = FkRemap & { owns?: TargetTableName };

/**
 * The remaps of a recorded requirement onto a reference to an imported parent whose recorded evidence
 * does not name that parent ({@link remapOwner}). Finalize may not treat a row of such a requirement as
 * final: nothing proves its key resolves through the parent's own import (#2512, Copilot r4562590050).
 */
export function unprovenRemaps(
  mapping: Pick<TableMapping, "targetTable"> & { fkRemaps: readonly RecordedFkRemap[] },
): RecordedFkRemap[] {
  const owned = ownedReferenceColumns(mapping.targetTable);
  return mapping.fkRemaps.filter((fk) => {
    const parent = owned.get(canonicalColumnFor(mapping.targetTable, fk.targetColumn));
    return parent !== undefined && fk.owns !== parent;
  });
}
