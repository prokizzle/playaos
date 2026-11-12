/**
 * The verification requirements an import run used (playa-0i3qp.11.5.13): each table and fan-out its
 * plan enabled, reduced to what the pending check reads. Finalize checks the default plan plus every
 * requirement any run recorded, so a custom mapping or fan-out an operator later disables still has
 * to be complete before its year verifies.
 *
 * A requirement is stored as stable JSON in `migration_id_map.source_uuid` (see
 * `migration-provenance.ts`). Two runs with the same table rule record it once.
 */

import { z } from "zod/v4";

import type {
  ColumnMapping,
  FanoutMapping,
  MappingPlan,
  TableMapping,
  TargetTableName,
} from "./migration-mapping-types";
import { RunPrerequisiteError } from "./migration-run-errors";
import { targetYearOf } from "./migration-year-event";

/**
 * The longest requirement stored. `source_uuid` is in a btree unique index, whose entries must stay
 * well under Postgres's ~2.7 kB limit; a reduced mapping is a few hundred bytes.
 */
export const MAX_REQUIREMENT_LENGTH = 2000;

/** A column that decides the target row's year: one writing `year`, or one reading the source `year`. */
function decidesYear(column: ColumnMapping): boolean {
  if ("sourceColumn" in column && column.sourceColumn === "year") return true;
  if ("targetColumns" in column) return (column.targetColumns as readonly string[]).includes("year");
  return "targetColumn" in column && column.targetColumn === "year";
}

/** The parts of a mapping the pending check reads, in a fixed key order. */
export function reduceMapping(mapping: TableMapping): TableMapping {
  return {
    sourceTable: mapping.sourceTable,
    targetTable: mapping.targetTable,
    enabled: true,
    idStrategy: { kind: "auto" },
    ...(mapping.idMapKey ? { idMapKey: mapping.idMapKey } : {}),
    ...(mapping.rowTransform ? { rowTransform: mapping.rowTransform } : {}),
    columns: mapping.columns.filter(decidesYear),
    fkRemaps: mapping.fkRemaps
      .filter((fk) => fk.resolveVia === "table_id" && fk.mapKey)
      .map((fk) => ({
        sourceColumn: fk.sourceColumn,
        targetColumn: fk.targetColumn,
        resolveVia: fk.resolveVia,
        mapKey: fk.mapKey,
        onUnresolved: fk.onUnresolved,
      })),
    ...(mapping.fanouts?.length
      ? { fanouts: mapping.fanouts.map((f) => ({ ...f, columns: [] }) satisfies FanoutMapping) }
      : {}),
  };
}

/** A mapping's requirement, as stored. Throws when it is too long to store. */
export function requirementOf(mapping: TableMapping): string {
  const json = JSON.stringify(reduceMapping(mapping));
  if (json.length > MAX_REQUIREMENT_LENGTH)
    throw new Error(`The ${mapping.sourceTable} → ${mapping.targetTable} mapping is too large to record`);
  return json;
}

const stored = z.object({
  sourceTable: z.string().min(1),
  targetTable: z.string().min(1),
  idMapKey: z.string().min(1).optional(),
  rowTransform: z.string().min(1).optional(),
  columns: z.array(z.object({ kind: z.string() }).passthrough()),
  fkRemaps: z.array(
    z.object({
      sourceColumn: z.string(),
      targetColumn: z.string(),
      resolveVia: z.literal("table_id"),
      mapKey: z.string().min(1),
      onUnresolved: z.string(),
    }),
  ),
  fanouts: z.array(z.object({ sourceColumn: z.string(), targetTable: z.string() }).passthrough()).optional(),
});

/** A stored requirement that does not parse. Finalize refuses rather than skip the table it names. */
export class UnreadableRequirementError extends Error {
  constructor() {
    super("A recorded import requirement could not be read");
    this.name = "UnreadableRequirementError";
  }
}

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    throw new UnreadableRequirementError();
  }
}

/** A stored requirement as a mapping. Throws {@link UnreadableRequirementError} on one that does not parse. */
export function mappingOfRequirement(json: string): TableMapping {
  const parsed = stored.safeParse(parseJson(json));
  if (!parsed.success) throw new UnreadableRequirementError();
  const value = parsed.data;
  return {
    ...value,
    targetTable: value.targetTable as TargetTableName,
    enabled: true,
    idStrategy: { kind: "auto" },
  } as TableMapping;
}

/** The distinct requirements of `mappings`, as mappings, in first-seen order. */
export function distinctRequirements(mappings: readonly TableMapping[]): TableMapping[] {
  const seen = new Map<string, TableMapping>();
  for (const mapping of mappings) {
    const key = requirementOf(mapping);
    if (!seen.has(key)) seen.set(key, mappingOfRequirement(key));
  }
  return [...seen.values()];
}

/**
 * Refuse a plan whose enabled tables the pending check could not read a single year for (two mappings
 * onto `year`), before the run writes or records anything: a stored requirement finalize cannot
 * resolve would block its rows' years with no rerun able to clear it.
 */
export function assertResolvableRequirements(plan: MappingPlan): void {
  for (const mapping of plan.tables.filter((t) => t.enabled)) {
    try {
      targetYearOf(mapping);
    } catch (err) {
      throw new RunPrerequisiteError(
        "requirement_unresolvable",
        `${err instanceof Error ? err.message : "A mapping's year could not be read"}. Nothing was imported. Map year once and run the import again.`,
      );
    }
  }
}
