/**
 * One id-map key names rows of one target table (#2512, A1).
 *
 * A `table_id` remap resolves a reference through an id-map key, and the owned-reference rule accepts a
 * key that writes the parent (`keysWriting`). That proves nothing if the same key can also hold rows of
 * another table: a plan could import bike types under the discount codes' key, with an id strategy
 * that keeps a source column, and a scholarship remapped through that key would name a code the
 * import never created. So a plan may write a key only for the one table it belongs to:
 *
 * - two enabled mappings (or fan-outs) that write one key must target the same table;
 * - a key the default plan writes belongs to the default plan's table for it, whether this plan maps
 *   that table, disables it or omits it. An earlier import may already have filled the key, and no
 *   other table may write into it;
 * - a reserved key ({@link RESERVED_KEY_PREFIXES}: provenance, auth users) is never a plan's key.
 *
 * A disabled mapping writes nothing, so it claims no key and conflicts with none.
 */

import type { MappingPlan, TableMapping, TargetTableName } from "./migration-mapping-types";
import { RunPrerequisiteError } from "./migration-run-errors";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

/**
 * Prefixes of the id-map keys the importer writes for itself: provenance (`migration:*`,
 * `camp_years:import_source`) and the auth-user map (`authuser:members`). A test checks that each of
 * those constants starts with one of these.
 */
export const RESERVED_KEY_PREFIXES: readonly string[] = ["migration:", "camp_years:", "authuser:"];

/** `mapKeyOf` in `migration-provenance.ts`, and `fanoutKey` in `migration-camp-year-steps.ts`. */
const keyOf = (mapping: Pick<TableMapping, "idMapKey" | "sourceTable">): string =>
  mapping.idMapKey ?? mapping.sourceTable;
const fanoutKeyOf = (table: TargetTableName): string => `fanout:${table}`;

/** Each id-map key `mapping` writes, with the table whose rows its entries name. */
export function keysOf(mapping: TableMapping): [string, TargetTableName][] {
  return [
    [keyOf(mapping), mapping.targetTable],
    ...(mapping.fanouts ?? []).map((f): [string, TargetTableName] => [fanoutKeyOf(f.targetTable), f.targetTable]),
  ];
}

/** The table each key of the default plan belongs to, from every one of its mappings, enabled or not. */
export const DEFAULT_KEY_TABLES: ReadonlyMap<string, TargetTableName> = new Map(
  WAFW_DEFAULT_PLAN.tables.flatMap(keysOf),
);

/** The default plan's profiles key: members resolve through it when a plan maps no profiles. */
export const DEFAULT_MEMBER_KEY = "profiles";

const profilesMappings = (plan: MappingPlan): TableMapping[] => plan.tables.filter((t) => t.targetTable === "profiles");

/**
 * The id-map key members resolve through (#2512): the key the plan's profiles mapping writes, enabled
 * or not (a disabled one names members an earlier import wrote), never the key its source table names.
 * With no profiles mapping, the default plan's ({@link DEFAULT_MEMBER_KEY}). Undefined when two
 * mappings produce profiles: there is no single member map, and the plan is refused ({@link keyConflicts}).
 * The key's binding decides whether it may be read (`memberKeyFor` in `migration-key-bindings.ts`).
 */
export function memberKeyOf(plan: MappingPlan): string | undefined {
  const producers = profilesMappings(plan);
  if (producers.length > 1) return undefined;
  const [producer] = producers;
  return producer ? keyOf(producer) : DEFAULT_MEMBER_KEY;
}

/** The conflict of a plan with more than one profiles mapping, or null. */
export function profilesProducerConflict(plan: MappingPlan): KeyConflict | null {
  const producers = profilesMappings(plan);
  const [first] = producers;
  if (!first || producers.length === 1) return null;
  return {
    key: keyOf(first),
    table: "profiles",
    message: `profiles is mapped from ${producers.map((p) => p.sourceTable).join(" and ")}; members resolve through one member map, so keep one profiles mapping`,
  };
}

/** An id-map key `plan` writes for a table it does not belong to. */
export interface KeyConflict {
  key: string;
  table: TargetTableName;
  message: string;
}

/** Every id-map key the enabled mappings of `plan` write against the rules above. */
export function keyConflicts(plan: MappingPlan): KeyConflict[] {
  const tablesOf = new Map<string, TargetTableName[]>();
  for (const mapping of plan.tables.filter((t) => t.enabled))
    for (const [key, table] of keysOf(mapping)) {
      const tables = tablesOf.get(key) ?? [];
      if (!tables.includes(table)) tablesOf.set(key, [...tables, table]);
    }
  const conflicts: KeyConflict[] = [];
  for (const [key, tables] of tablesOf) {
    const [table] = tables as [TargetTableName];
    const owner = DEFAULT_KEY_TABLES.get(key);
    if (RESERVED_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)))
      conflicts.push({ key, table, message: `id map key "${key}" is reserved for the importer; use another key` });
    else if (owner)
      // A default key: name each table that is not its owner, whether or not the owner is mapped too.
      for (const other of tables.filter((t) => t !== owner))
        conflicts.push({
          key,
          table: other,
          message: `id map key "${key}" belongs to ${owner}, so ${other} may not use it; use another key`,
        });
    else if (tables.length > 1)
      conflicts.push({
        key,
        table,
        message: `id map key "${key}" is written for ${tables.join(" and ")}; one key may name rows of one table only`,
      });
  }
  const producer = profilesProducerConflict(plan);
  return producer ? [...conflicts, producer] : conflicts;
}

/** Refuse `plan` before anything is written when it writes a key for a table it does not belong to. */
export function assertKeyOwnership(plan: MappingPlan): void {
  const conflicts = keyConflicts(plan);
  if (conflicts.length === 0) return;
  const lines = conflicts.map((c) => `${c.table}: ${c.message}`).join("; ");
  throw new RunPrerequisiteError("key_conflict", `${lines}. Nothing was imported. Fix the mapping and run again.`);
}
