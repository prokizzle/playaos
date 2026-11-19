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
import { type RecordedFkRemap, remapOwner } from "./migration-owned-references";
import { inheritsEvent } from "./migration-participation";
import { RunPrerequisiteError } from "./migration-run-errors";
import { targetYearOf } from "./migration-year-event";

/**
 * The longest requirement stored. `source_uuid` is in a btree unique index, whose entries must stay
 * well under Postgres's ~2.7 kB limit; a reduced mapping is a few hundred bytes.
 */
export const MAX_REQUIREMENT_LENGTH = 2000;

/**
 * The format of a group C child's requirement that holds everything the runner's builder reads
 * (`reduceMapping`). Only `reduceMapping` writes it, and only for a whole mapping. A group C record
 * without this exact value is partial, whatever else it holds: #2492 stored `idStrategy: auto` and
 * only table-id remaps, and an earlier build of this branch stored no member map. Bump it when the
 * builder starts to read something a record does not hold.
 *
 * 2: each remap onto a reference to an imported parent records the parent its run proved its key
 * imports (`owns`, `remapOwner`), which finalize checks before it treats a row as final (#2512,
 * Copilot r4562590050). A format 1 record holds no such evidence, so it is partial.
 */
export const REQUIREMENT_FORMAT = 2;

/** A column that decides the target row's year: one writing `year`, or one reading the source `year`. */
function decidesYear(column: ColumnMapping): boolean {
  if ("sourceColumn" in column && column.sourceColumn === "year") return true;
  if ("targetColumns" in column) return (column.targetColumns as readonly string[]).includes("year");
  return "targetColumn" in column && column.targetColumn === "year";
}

/**
 * A recorded requirement as a mapping. It is evaluated with what it recorded and nothing from the
 * plan finalize runs with: an absent field stays absent (Copilot r4559883575).
 */
export interface Requirement extends TableMapping {
  /** Each remap with the parent its run proved it resolves through ({@link reduceMapping}). */
  fkRemaps: RecordedFkRemap[];
  /**
   * A group C child with a member remap: the id map its members resolved through in the run that
   * recorded it (`memberKeyOf` of that run's plan). Absent when that plan had no single member map, so
   * no member resolves, as in that run.
   */
  memberMapKey?: string;
  /** {@link REQUIREMENT_FORMAT}, on a group C child whose whole mapping is recorded. */
  format?: number;
  /**
   * A group C child recorded without {@link REQUIREMENT_FORMAT}. Finalize cannot rebuild the run's
   * row from it, so none of its rows is ever final.
   */
  partial?: true;
}

/**
 * The parts of a mapping the pending check reads, in a fixed key order. For most tables that is what
 * decides a row's year and selection: the year columns and the table-id parents. A group C child keeps
 * everything the runner's builder reads (`builtMainRow`), so the row finalize builds to read the parent
 * it names is the one a re-run builds:
 * - every column (constants, value maps and splits included) and every FK remap, member ones too: a
 *   member remap that does not resolve drops the row before its event check;
 * - its id strategy, whose source column auto-copy leaves out;
 * - the member id map (`memberMapKey`). A plan mapping takes `memberMapKey`, its plan's member
 *   source. A recorded requirement keeps its own, or none: never pass a plan's for it;
 * - on each remap onto a reference to an imported parent, `owns`: the parent `plan` proves its key
 *   imports (`remapOwner`). A plan mapping takes it from `plan`, the plan it runs with; without a plan
 *   none is proven. A recorded requirement keeps the evidence its run recorded: never pass a plan for it;
 * - {@link REQUIREMENT_FORMAT}, which says all of the above is there. A partial requirement stays
 *   partial: it gets no format.
 * Its fan-outs keep their source column, which auto-copy also leaves out. `campYear` and
 * `unmappedSourcePolicy` are not read by the builder.
 */
export function reduceMapping(
  mapping: TableMapping | Requirement,
  memberMapKey?: string,
  plan?: MappingPlan,
): Requirement {
  const whole = inheritsEvent(mapping.targetTable);
  const recorded = "memberMapKey" in mapping ? mapping.memberMapKey : undefined;
  if (recorded !== undefined && memberMapKey !== undefined && recorded !== memberMapKey)
    throw new Error("A recorded requirement keeps its own member map");
  const memberKey = recorded ?? memberMapKey;
  const partial = "partial" in mapping && mapping.partial === true;
  const memberRemapped = whole && mapping.fkRemaps.some((fk) => fk.resolveVia !== "table_id");
  return {
    sourceTable: mapping.sourceTable,
    targetTable: mapping.targetTable,
    enabled: true,
    idStrategy: whole ? mapping.idStrategy : { kind: "auto" },
    ...(mapping.idMapKey ? { idMapKey: mapping.idMapKey } : {}),
    ...(mapping.rowTransform ? { rowTransform: mapping.rowTransform } : {}),
    columns: whole ? [...mapping.columns] : mapping.columns.filter(decidesYear),
    fkRemaps: mapping.fkRemaps
      .filter((fk) => whole || (fk.resolveVia === "table_id" && fk.mapKey))
      .map((fk): RecordedFkRemap => {
        const owns = plan ? remapOwner(fk, mapping.targetTable, plan) : (fk as RecordedFkRemap).owns;
        return {
          sourceColumn: fk.sourceColumn,
          targetColumn: fk.targetColumn,
          resolveVia: fk.resolveVia,
          ...(fk.mapKey ? { mapKey: fk.mapKey } : {}),
          onUnresolved: fk.onUnresolved,
          ...(owns ? { owns } : {}),
        };
      }),
    ...(mapping.fanouts?.length
      ? { fanouts: mapping.fanouts.map((f) => ({ ...f, columns: [] }) satisfies FanoutMapping) }
      : {}),
    ...(memberRemapped && memberKey ? { memberMapKey: memberKey } : {}),
    ...(whole && !partial ? { format: REQUIREMENT_FORMAT } : {}),
    ...(whole && partial ? { partial: true as const } : {}),
  };
}

/**
 * A mapping's requirement, as stored, with `memberMapKey` the plan's member key
 * (`memberKeyOf`) and its remaps' ownership read from `plan` ({@link reduceMapping}). Throws when it
 * is too long to store.
 */
export function requirementOf(mapping: TableMapping | Requirement, memberMapKey?: string, plan?: MappingPlan): string {
  const json = JSON.stringify(reduceMapping(mapping, memberMapKey, plan));
  if (json.length > MAX_REQUIREMENT_LENGTH)
    throw new Error(`The ${mapping.sourceTable} → ${mapping.targetTable} mapping is too large to record`);
  return json;
}

const stored = z.object({
  sourceTable: z.string().min(1),
  targetTable: z.string().min(1),
  idMapKey: z.string().min(1).optional(),
  rowTransform: z.string().min(1).optional(),
  // #2492 stored `auto` for every table. Not a sign of a whole record: only `format` is.
  idStrategy: z.object({ kind: z.string() }).passthrough().optional(),
  columns: z.array(z.object({ kind: z.string() }).passthrough()),
  fkRemaps: z.array(
    z.union([
      z.object({
        sourceColumn: z.string(),
        targetColumn: z.string(),
        resolveVia: z.literal("table_id"),
        mapKey: z.string().min(1),
        onUnresolved: z.string(),
        owns: z.string().min(1).optional(),
      }),
      // Recorded for a group C child only (`reduceMapping`).
      z.object({
        sourceColumn: z.string(),
        targetColumn: z.string(),
        resolveVia: z.literal("member_id_to_profile_id"),
        onUnresolved: z.string(),
        owns: z.string().min(1).optional(),
      }),
    ]),
  ),
  fanouts: z.array(z.object({ sourceColumn: z.string(), targetTable: z.string() }).passthrough()).optional(),
  memberMapKey: z.string().min(1).optional(),
  format: z.number().int().optional(),
  partial: z.literal(true).optional(),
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
export function mappingOfRequirement(json: string): Requirement {
  const parsed = stored.safeParse(parseJson(json));
  if (!parsed.success) throw new UnreadableRequirementError();
  const value = parsed.data;
  // A group C record is whole only when `reduceMapping` marked it so. Any other one may lack member
  // remaps, columns, the id strategy or the member map the runner's builder read, so it can never
  // prove a row final. Decided before the id strategy default below, never from which fields exist.
  const whole = inheritsEvent(value.targetTable as TargetTableName);
  const partial = whole && (value.partial === true || value.format !== REQUIREMENT_FORMAT);
  const { partial: _stored, format: _format, ...rest } = value;
  return {
    ...rest,
    targetTable: value.targetTable as TargetTableName,
    enabled: true,
    idStrategy: value.idStrategy ?? { kind: "auto" },
    ...(whole && !partial ? { format: REQUIREMENT_FORMAT } : {}),
    ...(partial ? { partial: true as const } : {}),
  } as Requirement;
}

/**
 * The distinct requirements finalize checks, in first-seen order: the plan's mappings, each with
 * `memberMapKey` (that plan's member source) and its remaps' ownership read from `plan`, then the
 * recorded ones exactly as recorded.
 */
export function distinctRequirements(
  planMappings: readonly TableMapping[],
  memberMapKey: string | undefined,
  recorded: readonly Requirement[],
  plan?: MappingPlan,
): Requirement[] {
  const seen = new Map<string, Requirement>();
  const add = (key: string) => {
    if (!seen.has(key)) seen.set(key, mappingOfRequirement(key));
  };
  for (const mapping of planMappings) add(requirementOf(mapping, memberMapKey, plan));
  for (const requirement of recorded) add(requirementOf(requirement));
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
