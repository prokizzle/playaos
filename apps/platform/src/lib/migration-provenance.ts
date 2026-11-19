/**
 * What an import records about where its imported years came from (playa-0i3qp.11.5.13), so the
 * operator's finalize verifies a year against the same source and the same year attribution.
 *
 * Both records live in the org's `migration_id_map`, like the intent record, and point at the year's
 * event id:
 * - {@link SOURCE_PROJECT_KEY}: `<year>:<source project origin>`, one per imported year, for finalize.
 *   It is always the org's origin, since an import from another project is refused.
 * - {@link YEAR_ATTRIBUTION_KEY}: `<id-map key>:<year>`, for each year-less source table the operator
 *   attributed to a camp year in the map-fields step (pending payer requests, the base-dues Givebutter
 *   selection). A table attributed to several years across runs has one record per year.
 * - {@link REQUIREMENT_KEY}: each table and fan-out the run's plan enabled, as stable JSON
 *   (`migration-requirements.ts`) → the org id. Never removed: a later run that disables the table
 *   leaves it, so finalize still checks it.
 * - {@link REQUIREMENTS_RECORDED_KEY}: `<year>` → the year's event, once a run recorded its
 *   requirements while the year existed. A year without it was imported before requirements were
 *   recorded, and finalize refuses it.
 *
 * - {@link ORG_SOURCE_KEY}: the source project origin → the org id, once per org. Every id map is
 *   org-wide, so an org imports from one project. The runner records it, or checks it, under the fence
 *   before any import write (`claimImportOrigin`), whatever years the run opens.
 *
 * The runner records the rest after it opens the years (`RunnerPorts.recordImportProvenance`), in one
 * fenced transaction. A run that dies before then leaves an imported year without them, and finalize
 * refuses it until an import from the source records them.
 */

import type { Tx } from "@playa-os/db";

import { hasMappings, loadLookup, recordMappings } from "./migration-id-map";
import { memberKeyOf } from "./migration-key-ownership";
import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import { assertResolvableRequirements, mappingOfRequirement, requirementOf } from "./migration-requirements";
import { RunPrerequisiteError } from "./migration-run-errors";

export const SOURCE_PROJECT_KEY = "camp_years:import_source";
export const ORG_SOURCE_KEY = "migration:org_source";
export const YEAR_ATTRIBUTION_KEY = "migration:year_attribution";
export const REQUIREMENT_KEY = "migration:requirement";
export const REQUIREMENTS_RECORDED_KEY = "migration:requirements_recorded";

/**
 * Whether the table's rows carry no year of their own, so the camp year the operator picks in
 * map-fields is the only year they have: pending payer requests (a `year` constant) and the base-dues
 * Givebutter selection (`campYear`).
 */
export function needsYearAttribution(mapping: TableMapping): boolean {
  return mapping.rowTransform === "wafw_shelter_payer_request" || mapping.rowTransform === "wafw_base_dues_provider";
}

/** The id-map key a table's rows are mapped under. */
export const mapKeyOf = (mapping: TableMapping): string => mapping.idMapKey ?? mapping.sourceTable;

/** The camp year the operator attributed the table to, or null when none (or not an integer). */
export function attributedYearOf(mapping: TableMapping): number | null {
  if (mapping.rowTransform === "wafw_base_dues_provider")
    return mapping.campYear !== undefined && Number.isInteger(mapping.campYear) ? mapping.campYear : null;
  const constant = mapping.columns.find((c) => c.kind === "constant" && c.targetColumn === "year");
  if (constant?.kind !== "constant") return null;
  const year = Number(constant.value);
  return constant.value.trim() !== "" && Number.isInteger(year) ? year : null;
}

/** `<year>:<rest>` split at the first colon, or null when the year is not an integer. */
function yearKey(key: string): { year: number; rest: string } | null {
  const colon = key.indexOf(":");
  if (colon <= 0) return null;
  const year = Number(key.slice(0, colon));
  return Number.isInteger(year) ? { year, rest: key.slice(colon + 1) } : null;
}

/** The source project each imported year recorded, by year. */
export async function loadSourceProjects(tx: Tx, orgId: string): Promise<Map<number, string>> {
  const projects = new Map<number, string>();
  for (const key of (await loadLookup(tx, orgId, SOURCE_PROJECT_KEY)).keys()) {
    const parsed = yearKey(key);
    if (parsed && !projects.has(parsed.year)) projects.set(parsed.year, parsed.rest);
  }
  return projects;
}

/** The years each attributed table was attributed to, by id-map key. */
export async function loadYearAttributions(tx: Tx, orgId: string): Promise<Map<string, Set<number>>> {
  const attributions = new Map<string, Set<number>>();
  for (const key of (await loadLookup(tx, orgId, YEAR_ATTRIBUTION_KEY)).keys()) {
    const colon = key.lastIndexOf(":");
    const year = Number(key.slice(colon + 1));
    if (colon <= 0 || !Number.isInteger(year)) continue;
    const mapKey = key.slice(0, colon);
    attributions.set(mapKey, new Set([...(attributions.get(mapKey) ?? []), year]));
  }
  return attributions;
}

/** The source project the org's imports are bound to, or null before any import recorded one. */
export async function loadOrgOrigin(tx: Tx, orgId: string): Promise<string | null> {
  const [origin] = [...(await loadLookup(tx, orgId, ORG_SOURCE_KEY)).keys()].sort();
  return origin ?? null;
}

function mismatch(recorded: string, origin: string): RunPrerequisiteError {
  return new RunPrerequisiteError(
    "source_project_mismatch",
    `This organization was imported from ${recorded}. An import from ${origin} would mix two projects' rows into one id map. Nothing was imported. Connect ${recorded} to continue.`,
  );
}

/**
 * Bind the org to `origin` on its first import, or refuse a run from any other project. An org with
 * id-map rows but no recorded origin (imported before the origin was recorded) is refused: nothing
 * says which project its ids came from. Call under the run's fence, before any import write.
 */
export async function claimImportOrigin(tx: Tx, orgId: string, origin: string): Promise<void> {
  const bound = await loadOrgOrigin(tx, orgId);
  if (bound === null) {
    if (await hasMappings(tx, orgId))
      throw new RunPrerequisiteError(
        "origin_unrecorded",
        `This organization has imported rows but no recorded source project, so the import cannot tell whether ${origin} is the project they came from. Nothing was imported. Record the organization's source project to continue.`,
      );
    await recordMappings(tx, orgId, [{ sourceTable: ORG_SOURCE_KEY, sourceUuid: origin, targetId: orgId }]);
  } else if (bound !== origin) throw mismatch(bound, origin);
  assertImportOrigin(await loadSourceProjects(tx, orgId), origin);
}

/**
 * Refuse an import from any project but the one the org's imports recorded. The id maps are
 * org-wide, so a run from another project (a clone) would fill missing ids into them while the
 * recorded origin stays, and finalize against it would pass.
 */
export function assertImportOrigin(recorded: ReadonlyMap<number, string>, origin: string): void {
  const other = [...new Set(recorded.values())].find((project) => project !== origin);
  if (other !== undefined) throw mismatch(other, origin);
}

/** Every requirement any run recorded, as mappings. Throws on one that does not parse. */
export async function loadRequirements(tx: Tx, orgId: string): Promise<TableMapping[]> {
  return [...(await loadLookup(tx, orgId, REQUIREMENT_KEY)).keys()].map(mappingOfRequirement);
}

/** The years a run recorded its requirements for. */
export async function loadRequirementYears(tx: Tx, orgId: string): Promise<Set<number>> {
  const keys = [...(await loadLookup(tx, orgId, REQUIREMENTS_RECORDED_KEY)).keys()];
  return new Set(keys.map(Number).filter(Number.isInteger));
}

/**
 * Record the source project of every imported year that has none, the plan's year attributions
 * for imported years, and the plan's requirements (each enabled table, with its fan-outs). `yearEvents` is each imported year's event id (from its intent record).
 * Call under the run's fence, which holds the org lock, so two runs cannot both claim a year.
 */
export async function recordImportProvenance(
  tx: Tx,
  orgId: string,
  input: { origin: string; plan: MappingPlan; yearEvents: ReadonlyMap<number, string> },
): Promise<void> {
  const bound = await loadOrgOrigin(tx, orgId);
  if (bound === null)
    throw new RunPrerequisiteError("origin_unrecorded", "The import's source project was not recorded before it ran.");
  if (bound !== input.origin) throw mismatch(bound, input.origin);
  const recorded = await loadSourceProjects(tx, orgId);
  assertImportOrigin(recorded, input.origin);
  assertResolvableRequirements(input.plan);
  const projects = [...input.yearEvents]
    .filter(([year]) => !recorded.has(year))
    .map(([year, eventId]) => ({
      sourceTable: SOURCE_PROJECT_KEY,
      sourceUuid: `${year}:${input.origin}`,
      targetId: eventId,
    }));
  const attributions = input.plan.tables.filter(needsYearAttribution).flatMap((mapping) => {
    const year = attributedYearOf(mapping);
    const eventId = year === null ? undefined : input.yearEvents.get(year);
    return eventId
      ? [{ sourceTable: YEAR_ATTRIBUTION_KEY, sourceUuid: `${mapKeyOf(mapping)}:${year}`, targetId: eventId }]
      : [];
  });
  const requirements = input.plan.tables
    .filter((mapping) => mapping.enabled)
    .map((mapping) => ({
      sourceTable: REQUIREMENT_KEY,
      sourceUuid: requirementOf(mapping, memberKeyOf(input.plan), input.plan),
      targetId: orgId,
    }));
  const recordedYears = [...input.yearEvents].map(([year, eventId]) => ({
    sourceTable: REQUIREMENTS_RECORDED_KEY,
    sourceUuid: String(year),
    targetId: eventId,
  }));
  await recordMappings(tx, orgId, [...projects, ...attributions, ...requirements, ...recordedYears]);
}
