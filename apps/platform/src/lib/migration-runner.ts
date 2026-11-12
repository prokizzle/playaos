/**
 * The FK-ordered migration runner (PLA-837 / 207b). Walks the {@link MappingPlan} in target
 * FK-dependency order, transforms each source row through the PLA-833 helpers, injects `org_id`,
 * remaps source member FKs to PlayaOS profile ids, and writes the rows — chunked, idempotent.
 *
 * IO is injected via {@link RunnerPorts} so the orchestration is unit-testable with fakes; the real
 * adapters wrap the source PostgREST read, the Drizzle insert, and the PLA-836 id-map. Idempotency
 * is a pre-insert skip keyed off the id-map (this run or a prior one); the same map seeds the
 * member→profile FK lookup so children resolve even when profiles were imported on an earlier run.
 */

import { campYearsWaitingYears, fanoutKey, fanoutYear } from "./migration-camp-year-steps";
import { applyColumns } from "./migration-columns";
import { consumedSourceColumns } from "./migration-consumed-columns";
import type { IdMapWrite } from "./migration-id-map-write";
import type { FanoutMapping, MappingPlan, TableMapping, TargetTableName } from "./migration-mapping-types";
import { assertResolvableRequirements } from "./migration-requirements";
import { RunPrerequisiteError } from "./migration-run-errors";
import { targetColumnMeta } from "./migration-target-schema";
import { generateUuid, isWafwPayerRequest, requirePayerRequestYear, resolveMemberFk } from "./migration-transforms";
import {
  ANNUAL_ONLY_TABLES,
  archivedWriteWarnings,
  assertNoEventMapping,
  attributeDuesTierEvents,
  attributeYearEvents,
  changedYearWarnings,
  isYearEventTable,
  type LoadFeeTierEvents,
  mappedYearOf,
  ownsEventColumn,
  type RefusedYears,
  type ResolveYearEvent,
  type RowYearCheck,
  rowGuardEvents,
  rowYearChecks,
  withYearEvent,
  type YearAttribution,
} from "./migration-year-event";

export type SourceRow = Record<string, unknown>;
export type TargetRow = Record<string, unknown>;

/** A source member whose profile needs a target Supabase auth user (PLA-835). */
export interface OrphanMember {
  sourceMemberId: string;
  email: string;
  name: string | null;
  /**
   * The auth id to preserve when creating the target user (the source auth id), or null to let
   * Supabase generate one. Set by the `auth_provisioned` id strategy.
   */
  desiredId?: string | null;
}

/** Target FK-dependency order: profiles first, then rows that reference them, then join tables. */
export const TARGET_ORDER: readonly TargetTableName[] = [
  "profiles",
  // Interviewer calendar feed tokens hang off the imported profile (keyed on profile_id).
  "profile_calendar_feed_tokens",
  "applications",
  "member_camp_years",
  "payments",
  "shelters",
  // Before dues lines: a line naming a fee tier takes its tier's event, so the tier must exist.
  "fee_tiers",
  "dues_payments",
  "refund_events",
  "shelter_assignments",
  "shelter_payer_requests",
  "fee_assignments",
  "givebutter_widgets",
  "givebutter_tier_mappings",
  "important_dates",
  // Camp content / ops (parents before the rows that reference them).
  "packing_list_categories",
  "packing_list_items",
  "personal_items",
  "packing_item_status",
  "containers",
  "packing_item_placements",
  "checklist_categories",
  "checklist_items",
  "member_tags",
  "member_tag_assignments",
  "documents",
  "document_signatures",
  "shift_types",
  "shifts",
  "shift_signups",
  "interviewers",
  "interviewer_availability",
  "availability_overrides",
  "booking_links",
  "interview_bookings",
  "meetings",
  "meeting_date_options",
  "meeting_rsvps",
  // A migrated scholarship's discount code row precedes the scholarship that links to it.
  "discount_codes",
  "scholarships",
  "playa_resources",
  "sap_allocations",
  "sap_assignments",
  "sap_day_allocations",
  "bike_types",
  "bike_inventory",
  "bike_rentals",
  "email_broadcasts",
  "email_broadcast_recipients",
  "email_logs",
  "device_tokens",
  "dismissed_duplicates",
  "app_config",
  "application_audit_logs",
  "discounts_applied",
];

export interface RunnerPorts {
  /** Resolve the canonical slug from the imported target row, with account/org ownership checked. */
  resolvePackingItemSlug?(kind: "camp" | "personal", targetId: string, accountId: string): Promise<string>;

  /** Verify/provision the global account from this org's mapped profile; check container ownership. */
  validatePackingOwner?(supabaseUserId: string, containerId?: string): Promise<void>;
  /** Commit target rows and their durable source maps together; no orphan writes on retry. */
  writeMappedRows?(
    target: TargetTableName,
    rows: TargetRow[],
    mapKey: string,
    entries: { sourceUuid: string; targetId: string }[],
  ): Promise<string[]>;

  /**
   * Verify the target fee tier the base-dues provider selection resolved to (through the fee_tiers
   * id-map) is this org's active `base_dues` tier for `year`; throws otherwise.
   */
  validateBaseDuesTier?(feeTierId: string, year: number): Promise<void>;
  /**
   * The target org's event for a camp year, by the year's camp-year mapping only (`campYearEvent`).
   * Year-keyed tables take it as their `event_id` (playa-0i3qp.11.96, playa-0i3qp.11.5.13).
   */
  resolveYearEvent?: ResolveYearEvent;
  /** The event of each fee tier in the org, for dues lines that name one (`attributeDuesTierEvents`). */
  loadFeeTierEvents?: LoadFeeTierEvents;
  /**
   * Insert rows of a table whose event the importer owns, in one transaction that first takes the org
   * lock and then rechecks every row's events FOR SHARE, holding both to commit: `guards[i]` names
   * row i's (its own event and its year's, which an annual-only row does not store), else its
   * `event_id`. Rows with an event archived since it was resolved are not written; those event ids
   * come back in `archivedEventIds`. Under the year-ownership lock it also re-resolves `years[i]`,
   * row i's year and the event attribution read for it, and writes no row of a year whose event
   * changed since (`changedYears`), so a year mapped mid-run never gets annual rows.
   */
  writeYearEventRows?: (
    table: TargetTableName,
    rows: TargetRow[],
    idMap: IdMapWrite,
    guards?: readonly (readonly (string | null)[])[],
    years?: readonly (RowYearCheck | null)[],
  ) => Promise<{ insertedIds: string[]; archivedEventIds: string[]; changedYears: number[] }>;
  /**
   * Open every source camp year before any year-keyed table imports (playa-0i3qp.11.5.13): planning
   * row, draft event and camp-year mapping, recorded as an import intent in the transaction that
   * creates the year. Idempotent across runs. Returns the years whose opening was refused, with why;
   * their rows are refused for every table.
   */
  provisionCampYears?(): Promise<ProvisionedCampYears>;
  /**
   * The same step for a run that opens no camp years (`member_camp_years` disabled): resolve each year
   * an earlier import provisioned, and refuse one whose event cannot take rows.
   */
  resolveCampYears?(): Promise<ProvisionedCampYears>;
  /**
   * After the years are open: record each imported year's source project and the plan's camp-year
   * attributions for year-less tables (`migration-provenance.ts`), which finalize verifies against.
   */
  recordImportProvenance?(plan: MappingPlan): Promise<void>;
  /**
   * Before anything writes: throw {@link RunPrerequisiteError} (`source_project_mismatch`) when the
   * org's imports recorded a source project other than the connected one.
   */
  checkImportOrigin?(): Promise<void>;
  /**
   * Write `member_camp_years` rows as event participation (playa-0i3qp.11.5.16): each year's event is
   * opened and the rows are written with their id mappings in the same transaction. A year the
   * import provisioned stays planning: the importer never completes one. Records its own mappings.
   */
  writeCampYearRows?(
    rows: { sourceUuid: string; row: TargetRow }[],
    mapKey: string,
  ): Promise<{ insertedIds: string[]; refused: number; warnings: string[] }>;
  /** Merge only the contractTemplate object into the existing target org settings. */
  mergeContractTemplate?(template: Record<string, unknown>): Promise<void>;
  /** All source rows for a table (the adapter paginates). */
  readSource(sourceTable: string): Promise<SourceRow[]>;
  /**
   * Insert target rows (chunked, conflict-ignore on the PK); returns the `id`s of the rows actually
   * inserted. The id-map entries of those rows are recorded in the same transaction, so a run killed
   * after the insert leaves no unmapped row (playa-0i3qp.11.115). A conflict-ignored row (its PK
   * already existed) is absent from the result and gets no mapping. `writeYearEventRows` does the same.
   */
  writeRows(targetTable: TargetTableName, rows: TargetRow[], idMap: IdMapWrite): Promise<string[]>;
  /** The (sourceUuid → targetId) map already recorded under a key (PLA-836). */
  loadLookup(mapKey: string): Promise<Map<string, string>>;
  /**
   * Provision (or resolve an existing) Supabase auth user for each orphan member, returning a
   * `sourceMemberId → auth user id` map (PLA-835). Idempotent + duplicate-email safe: a member whose
   * email already has an auth user links to it; a member that can't be provisioned (e.g. no email) is
   * simply absent from the returned map, and the runner then skips that profile.
   */
  provisionAuthUsers(members: OrphanMember[]): Promise<Map<string, string>>;
}

export interface TableResult {
  targetTable: TargetTableName;
  sourceTable: string;
  read: number;
  inserted: number;
  /** Already-imported (idempotent re-run) or dropped by a `skip_row` FK policy. */
  skipped: number;
  /** `done` when the table finished; `error` when it threw (counts are zeroed). */
  status: "done" | "error";
  /** Sample failure message when {@link TableResult.status} is `error`. */
  error?: string;
  /** Source data a `done` table deliberately did not import (e.g. unmapped provider selections). */
  warnings?: string[];
}

export interface RunResult {
  tables: TableResult[];
  /** Run-level warnings, such as the camp years an import left planning. */
  warnings?: string[];
  /** Tables the run did not start because its time budget ran out; "Re-run incomplete" runs them. */
  remaining?: TargetTableName[];
}

/**
 * Progress emitted as the run walks the plan, so the execute step can render per-table
 * pending→running→done/error live (PLA-838 / 207c). `run_failed` is not emitted by the runner
 * itself — it is part of the wire protocol the SSE route sends when the whole run throws before
 * (or independently of) any single table — so a client switch over the union stays exhaustive.
 */
export type ProgressEvent =
  | { type: "run_started"; tables: { targetTable: TargetTableName; sourceTable: string }[] }
  | { type: "table_started"; targetTable: TargetTableName; sourceTable: string }
  | { type: "auth_provision_started"; count: number }
  | { type: "auth_provision_done"; provisioned: number }
  | { type: "table_done"; result: TableResult }
  | { type: "table_error"; targetTable: TargetTableName; sourceTable: string; error: string }
  | { type: "run_done"; result: RunResult }
  /** `reason` names a run prerequisite (`RunPrerequisiteError`, `SourceReadError`) the panel acts on. */
  | { type: "run_failed"; error: string; reason?: string };

export interface RunMigrationOptions {
  /** Called as the run progresses; the execute step streams these to the client. */
  onProgress?: (event: ProgressEvent) => void;
  /** Run only these target tables (others skipped) — powers "re-run failed tables". */
  only?: ReadonlySet<TargetTableName>;
  /** Aborts the run between tables when the client disconnects. */
  signal?: AbortSignal;
  /**
   * True once the request's time budget is spent. Checked only before a table starts, so a table in
   * progress always finishes and no write transaction is cut.
   */
  outOfTime?: () => boolean;
}

const str = (v: unknown): string => (v == null ? "" : String(v));

function stampRouteOrg(row: TargetRow, orgId: string): void {
  delete row.orgId;
  row.org_id = orgId;
}

/** Auto-copy context for one table: which source columns are consumed, and which target columns accept a same-name copy. */
interface AutoCopyContext {
  consumed: ReadonlySet<string>;
  /** Target columns a same-name source column may copy into (excludes GENERATED columns). */
  target: ReadonlySet<string>;
}

/** The PlayaOS id for an inserted row: the source column verbatim, or a fresh uuid. */
function resolveTargetId(mapping: TableMapping, source: SourceRow): string {
  const strat = mapping.idStrategy;
  if (strat.kind === "source_column") return str(source[strat.column]);
  // `auto` (and `remap_table`, until it has a use) get a fresh id so the mapping is recordable.
  return generateUuid();
}

/**
 * A built row, or a skip. `dropped` marks a row the plan meant to import but could not (an FK it
 * could not resolve under `skip_row`), as opposed to a row its mapping filters out; `year` is the
 * year the row would have been stored under, or null when it has none.
 */
type MainOutcome =
  | { kind: "row"; row: TargetRow }
  | { kind: "skip"; dropped?: { year: number | null; column: string } };

const EMPTY_LOOKUP: ReadonlyMap<string, string> = new Map();

/**
 * Load the id-maps a table's `table_id` FK remaps resolve through (e.g. `payments` for
 * `dues_payments.payment_id`). Keyed by the id-map key so one lookup serves every remap that names it.
 */
async function loadFkRemapLookups(
  mapping: TableMapping,
  ports: RunnerPorts,
): Promise<Map<string, ReadonlyMap<string, string>>> {
  const lookups = new Map<string, ReadonlyMap<string, string>>();
  for (const fk of mapping.fkRemaps) {
    if (fk.resolveVia !== "table_id") continue;
    // Fail fast rather than silently resolving through an empty map (which would skip/null every FK
    // under this remap). The map-fields step validates this too; the execute route does not run the
    // semantic validator, so guard here as well.
    if (!fk.mapKey) throw new Error(`table_id remap for "${fk.targetColumn}" is missing mapKey`);
    if (lookups.has(fk.mapKey)) continue;
    lookups.set(fk.mapKey, await ports.loadLookup(fk.mapKey));
  }
  return lookups;
}

/**
 * Whether `mapping` writes `source` at all. Two mappings split one WAFW source table by row kind
 * (shelter assignments and payer requests); a row of the other kind is not this mapping's row.
 */
export function mappingSelectsRow(mapping: TableMapping, source: SourceRow): boolean {
  if (mapping.rowTransform === "wafw_shelter_payer_request") return isWafwPayerRequest(source);
  if (mapping.rowTransform === "wafw_shelter_assignment") return !isWafwPayerRequest(source);
  return true;
}

/**
 * The source rows a mapping imports, each with the `id` the runner records for it, before any FK or
 * year check (playa-0i3qp.11.5.13). A row transform's deliberate drops are left out: the provider
 * selections other than base dues, profiles without a usable calendar feed token, and duplicate
 * refund ids (`PENDING_EXCLUSIONS` in `migration-year-pending.ts`). The runner applies the same
 * transforms, so a row kept here is one the import writes or refuses.
 */
export function importableSourceRows(mapping: TableMapping, rows: readonly SourceRow[]): SourceRow[] {
  const selected = rows.filter((row) => mappingSelectsRow(mapping, row));
  switch (mapping.rowTransform) {
    case "wafw_base_dues_provider":
      return selected.filter(isBaseDuesSelection).map((s) => ({ ...s, id: BASE_DUES_TIER }));
    case "wafw_calendar_feed_token":
      return prepareCalendarFeedTokens(selected, []);
    case "wafw_refund_event":
      return prepareRefundEvents(selected, []);
    default:
      return selected;
  }
}

/**
 * A main row's columns, before its FKs and id: the plan's column transform, the same-name auto-copy
 * and the payer-request year. The finalize pending check reads a row's year from this same builder
 * ({@link builtMainYear}), so the year it waits on is the year the import writes.
 */
function buildMainColumns(
  mapping: TableMapping,
  source: SourceRow,
  orgId: string,
  autoCopy: AutoCopyContext,
): TargetRow {
  const row = applyColumns(mapping.columns, source, orgId);
  // Same-name auto-copy — the premise the validator's required-coverage check relies on, and without
  // which every unmapped NOT NULL column (`referral_code`, `payment_id`, `amount`, …) would be absent
  // from the INSERT. Copy any source column not otherwise consumed into its same-named target column,
  // skipping GENERATED columns (`profiles.name`) and anything an explicit mapping already wrote.
  for (const [srcCol, value] of Object.entries(source)) {
    if (autoCopy.consumed.has(srcCol)) continue;
    if (!autoCopy.target.has(srcCol)) continue;
    if (srcCol in row) continue;
    row[srcCol] = value;
  }
  stampRouteOrg(row, orgId);
  if (mapping.rowTransform === "wafw_shelter_payer_request") row.year = requirePayerRequestYear(row.year);
  return row;
}

/**
 * The camp year the runner stores on `source`'s main row under `mapping`, or null when it stores none
 * (playa-0i3qp.11.5.13). Built with {@link buildMainColumns} and written nowhere.
 */
export function builtMainYear(mapping: TableMapping, source: SourceRow): number | null {
  const autoCopy: AutoCopyContext = {
    consumed: consumedSourceColumns(mapping),
    target: targetColumnMeta(mapping.targetTable).autoCopyable,
  };
  return storedYear(buildMainColumns(mapping, source, "", autoCopy).year);
}

/**
 * The camp year the runner stores on `source`'s fan-out row, or null when it builds none (its
 * `year_joined` and `created_at` give no year). Built with {@link buildFanoutRow} and written nowhere.
 */
export function builtFanoutYear(f: FanoutMapping, source: SourceRow): number | null {
  const row = buildFanoutRow(f, source, "", "");
  return row === null ? null : storedYear(row[f.yearColumn]);
}

/** Transform one source row into a main target row, or skip it (FK `skip_row`). */
function transformMain(
  mapping: TableMapping,
  source: SourceRow,
  orgId: string,
  memberLookup: ReadonlyMap<string, string>,
  fkRemapLookups: ReadonlyMap<string, ReadonlyMap<string, string>>,
  targetId: string,
  isMemberSource: boolean,
  autoCopy: AutoCopyContext,
): MainOutcome {
  if (!mappingSelectsRow(mapping, source)) return { kind: "skip" };
  const row = buildMainColumns(mapping, source, orgId, autoCopy);
  for (const fk of mapping.fkRemaps) {
    // Member FKs resolve through the member map; table FKs through the referenced table's id-map.
    const lookup = fk.resolveVia === "table_id" ? (fkRemapLookups.get(fk.mapKey ?? "") ?? EMPTY_LOOKUP) : memberLookup;
    const res = resolveMemberFk(str(source[fk.sourceColumn]) || null, lookup, fk.onUnresolved);
    if (res.kind === "skip") return { kind: "skip", dropped: { year: storedYear(row.year), column: fk.sourceColumn } };
    row[fk.targetColumn] = res.value;
  }
  // A feed token row is keyed on its profile (no `id` column); see recordedTargetId.
  if (mapping.rowTransform !== "wafw_calendar_feed_token") row.id = targetId;
  // A member profile links to its Supabase auth user: `profiles.id` is the WAFW auth user id (or the
  // one just provisioned for an orphan), and `supabase_user_id` must carry the same id for the
  // auth-link unique index to resolve logins/RLS (PLA-835). Snake-case key → remapped on insert.
  if (isMemberSource) row.supabase_user_id = targetId;
  return { kind: "row", row };
}

/** Rows the plan meant to import but could not, by year, then by table and reason. */
type DroppedRows = Map<number, Map<string, { table: string; reason: string; ids: string[] }>>;

/** How many dropped source ids a warning names before it summarizes the rest. */
const DROPPED_IDS_NAMED = 10;

function noteDropped(dropped: DroppedRows, year: number, table: string, reason: string, sourceId: string): void {
  const byCause = dropped.get(year) ?? new Map<string, { table: string; reason: string; ids: string[] }>();
  const key = `${table}:${reason}`;
  const entry = byCause.get(key) ?? { table, reason, ids: [] };
  byCause.set(key, { ...entry, ids: [...entry.ids, sourceId] });
  dropped.set(year, byCause);
}

/**
 * One warning per year, table and reason for the rows that hold a year planning, naming the source
 * ids, so the wizard says which rows to fix (or remove from the source) before the year completes.
 */
function droppedRowWarnings(dropped: DroppedRows): string[] {
  return [...dropped]
    .sort(([a], [b]) => a - b)
    .flatMap(([year, byCause]) =>
      [...byCause.values()].map(({ table, reason, ids }) => {
        const named = ids.slice(0, DROPPED_IDS_NAMED).join(", ");
        const rest = ids.length > DROPPED_IDS_NAMED ? ` and ${ids.length - DROPPED_IDS_NAMED} more` : "";
        return `${ids.length} ${table} row(s) for ${year} were not imported because ${reason} (source ${named}${rest}). Import them, or remove them from the source, before the year is finalized.`;
      }),
    );
}

/** The year a built row is stored under, or null when it has no integer year. */
function storedYear(value: unknown): number | null {
  const year = Number(value);
  return value != null && value !== "" && Number.isInteger(year) ? year : null;
}

/** Build a fan-out junction row, or null when it can't be placed (year required but underivable). */
function buildFanoutRow(f: FanoutMapping, source: SourceRow, parentId: string, orgId: string): TargetRow | null {
  const year = fanoutYear(source);
  if (year == null) return null;
  const row = applyColumns(f.columns, source, orgId);
  stampRouteOrg(row, orgId);
  row[f.parentUserIdColumn] = parentId;
  row[f.yearColumn] = year;
  row.id = generateUuid();
  return row;
}

/**
 * Provision (or resolve existing) Supabase auth users for the newly-imported orphan members
 * (`auth_user_id IS NULL`, and with an email), emitting progress. Returns sourceMemberId → auth id.
 * Already-imported members are excluded (their profile is skipped anyway); the adapter dedups.
 */
async function provisionOrphans(
  sourceRows: SourceRow[],
  alreadyImported: ReadonlyMap<string, string>,
  ports: RunnerPorts,
  emit: (event: ProgressEvent) => void,
): Promise<Map<string, string>> {
  const orphans: OrphanMember[] = sourceRows
    .filter((s) => !alreadyImported.has(str(s.id)) && !str(s.auth_user_id) && str(s.email).trim())
    .map((s) => ({ sourceMemberId: str(s.id), email: str(s.email).trim(), name: (s.name as string | null) ?? null }));
  if (orphans.length === 0) return new Map();
  emit({ type: "auth_provision_started", count: orphans.length });
  const provisioned = await ports.provisionAuthUsers(orphans);
  emit({ type: "auth_provision_done", provisioned: provisioned.size });
  return provisioned;
}

/**
 * Provision/link a target Supabase auth user for EVERY not-already-imported member with an email
 * (`auth_provisioned` id strategy), preserving the source auth id (`desiredIdColumn`) when it is
 * free. A fresh target project holds none of the source auth users, so unlike {@link provisionOrphans}
 * this covers members that already have a source auth id too — the resolved target id is what the
 * profile PK and every child FK are keyed on. An unprovisionable member is absent from the map.
 */
async function provisionMembersForAuth(
  sourceRows: SourceRow[],
  alreadyImported: ReadonlyMap<string, string>,
  ports: RunnerPorts,
  emit: (event: ProgressEvent) => void,
  desiredIdColumn: string,
): Promise<Map<string, string>> {
  const members: OrphanMember[] = sourceRows
    .filter((s) => !alreadyImported.has(str(s.id)) && str(s.email).trim())
    .map((s) => ({
      sourceMemberId: str(s.id),
      email: str(s.email).trim(),
      name: (s.name as string | null) ?? null,
      desiredId: str(s[desiredIdColumn]) || null,
    }));
  if (members.length === 0) return new Map();
  emit({ type: "auth_provision_started", count: members.length });
  const provisioned = await ports.provisionAuthUsers(members);
  emit({ type: "auth_provision_done", provisioned: provisioned.size });
  return provisioned;
}

/** The source `givebutter_active_tier` selection (and target fee tier name) for base dues. */
const BASE_DUES_TIER = "base_dues";
/** The one provider selection with a target mapping; the import and the pending check share it. */
const isBaseDuesSelection = (s: SourceRow): boolean => s.tier === BASE_DUES_TIER;
/** Source fee tier names that denote base dues: legacy Waffles `base` is renamed to `base_dues` on import. */
const SOURCE_BASE_TIER_NAMES: ReadonlySet<string> = new Set(["base", BASE_DUES_TIER]);
/** The id-map the base-dues selection resolves its target fee tier through (the fee_tiers mapping's key). */
const FEE_TIERS_MAP_KEY = "fee_tiers";

/**
 * Turn the source `givebutter_active_tier` rows into the single base-dues tier mapping row. The target
 * fee tier is resolved at run time: the operator's {@link TableMapping.campYear} picks the source base
 * fee tier, whose imported id comes from the fee_tiers id-map — never a target UUID typed up front.
 * Other provider selections (standard/supporter/patron/rv_*) have no target mapping and are reported as
 * warnings rather than silently dropped.
 */
async function prepareBaseDuesProvider(
  mapping: TableMapping,
  sourceRows: SourceRow[],
  ports: RunnerPorts,
  warnings: string[],
): Promise<SourceRow[]> {
  const year = mapping.campYear;
  if (year === undefined || !Number.isInteger(year))
    throw new Error("Select the source camp year the base dues Givebutter selection belongs to");
  if (mapping.columns.some((c) => c.kind !== "drop" && c.kind !== "split" && c.targetColumn === "fee_tier_id"))
    throw new Error("The base dues fee tier is resolved from the imported fee tiers; remove the fee_tier_id mapping");
  if (!ports.validateBaseDuesTier) throw new Error("Base dues fee tier validation support is required");

  const others = sourceRows.filter((s) => !isBaseDuesSelection(s)).map((s) => str(s.tier));
  if (others.length > 0)
    warnings.push(
      `Givebutter selections not migrated (only base_dues has a target mapping): ${others.join(", ")}. Configure them in PlayaOS after cutover.`,
    );
  const selected = sourceRows.filter(isBaseDuesSelection);
  if (selected.length !== 1) throw new Error("Exactly one source base_dues provider selection is required");
  const [source] = selected;
  if (!source?.campaign_id || !source.item_id)
    throw new Error("Source base_dues campaign and item identifiers are required");

  const baseTiers = (await ports.readSource("fee_tiers")).filter(
    (t) => SOURCE_BASE_TIER_NAMES.has(str(t.name)) && Number(t.year) === year,
  );
  if (baseTiers.length !== 1)
    throw new Error(`Exactly one source base dues fee tier is required for ${year} (found ${baseTiers.length})`);
  const feeTierId = (await ports.loadLookup(FEE_TIERS_MAP_KEY)).get(str(baseTiers[0]?.id));
  if (!feeTierId) throw new Error(`Import the source ${year} base dues fee tier before its Givebutter selection`);
  await ports.validateBaseDuesTier(feeTierId, year);

  return [
    {
      ...source,
      id: BASE_DUES_TIER,
      fee_tier_id: feeTierId,
      campaign_id: String(source.campaign_id),
      item_id: String(source.item_id),
    },
  ];
}

/**
 * Shape source scholarships into the `discount_codes` rows PlayaOS scholarships link to (one-use, fixed,
 * base-dues-scoped codes). Waffles keeps the Givebutter code id and its synced state on the scholarship
 * itself; PlayaOS keeps them on the discount code, so without this row used/expire/refresh/delete on a
 * migrated scholarship cannot reach its Givebutter code. The campaign is the source base-dues selection.
 */
async function prepareScholarshipDiscountCodes(sourceRows: SourceRow[], ports: RunnerPorts): Promise<SourceRow[]> {
  let campaignId: string | null = null;
  if (sourceRows.some((s) => s.givebutter_discount_code_id != null)) {
    const base = (await ports.readSource("givebutter_active_tier")).filter((s) => s.tier === BASE_DUES_TIER);
    if (base.length !== 1 || !base[0]?.campaign_id)
      throw new Error("Scholarship Givebutter codes require the source base_dues Givebutter campaign selection");
    campaignId = String(base[0].campaign_id);
  }
  return sourceRows.map((s) => {
    const linked = s.givebutter_discount_code_id != null;
    return {
      ...s,
      givebutter_discount_code_id: linked ? String(s.givebutter_discount_code_id) : null,
      givebutter_campaign_id: linked ? campaignId : null,
      // The last synced provider state wins; a never-synced code falls back to the scholarship status.
      is_active: typeof s.givebutter_active === "boolean" ? s.givebutter_active : s.status === "assigned",
      current_uses: s.givebutter_used != null ? Number(s.givebutter_used) : s.status === "used" ? 1 : 0,
      max_uses: 1,
      applies_to: [BASE_DUES_TIER],
    };
  });
}

/**
 * Waffles stores Givebutter refund/transaction ids as bigint; PlayaOS keys refunds on the text id. Keep
 * the first row per refund id (the target is unique on `(org_id, givebutter_refund_id)`; a refund the
 * PlayaOS webhook already recorded is conflict-skipped on insert) and report source duplicates.
 */
function prepareRefundEvents(sourceRows: SourceRow[], warnings: string[]): SourceRow[] {
  const seen = new Set<string>();
  const out: SourceRow[] = [];
  const ordered = [...sourceRows].sort(
    (a, b) => str(a.created_at).localeCompare(str(b.created_at)) || str(a.id).localeCompare(str(b.id)),
  );
  for (const s of ordered) {
    const refundId = str(s.givebutter_refund_id);
    if (seen.has(refundId)) continue;
    seen.add(refundId);
    out.push({
      ...s,
      givebutter_refund_id: refundId,
      givebutter_transaction_id: s.givebutter_transaction_id == null ? null : String(s.givebutter_transaction_id),
    });
  }
  const duplicates = sourceRows.length - out.length;
  if (duplicates > 0)
    warnings.push(
      `${duplicates} duplicate source refund row(s) for an already-seen Givebutter refund id were not imported.`,
    );
  return out;
}

/** A bearer token PlayaOS stores as a uuid; anything else could never resolve a feed request. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Waffles keeps an interviewer's calendar feed token on `profiles`; PlayaOS keeps it in the server-only
 * `profile_calendar_feed_tokens` table (one row per profile, the token UNIQUE). Keep only profiles that
 * have a token, drop malformed ones, and keep the first profile per token (by source id) so the unique
 * index cannot fail the table; report what was left behind so the interviewer can rotate a new feed URL.
 */
function prepareCalendarFeedTokens(sourceRows: SourceRow[], warnings: string[]): SourceRow[] {
  const seen = new Set<string>();
  const out: SourceRow[] = [];
  let invalid = 0;
  let duplicates = 0;
  const ordered = sourceRows
    .filter((s) => s.calendar_feed_token != null && str(s.calendar_feed_token).trim() !== "")
    .sort((a, b) => str(a.id).localeCompare(str(b.id)));
  for (const s of ordered) {
    const token = str(s.calendar_feed_token).trim().toLowerCase();
    if (!UUID_RE.test(token)) {
      invalid++;
      continue;
    }
    if (seen.has(token)) {
      duplicates++;
      continue;
    }
    seen.add(token);
    out.push({ ...s, calendar_feed_token: token });
  }
  if (invalid > 0)
    warnings.push(
      `${invalid} calendar feed token(s) were not UUIDs and were not imported; those feeds must be re-issued.`,
    );
  if (duplicates > 0)
    warnings.push(
      `${duplicates} calendar feed token(s) were shared by more than one profile; only the first profile keeps the token.`,
    );
  return out;
}

/** The id the runner records for an inserted row: its `id`, or the profile key for a feed token row. */
function recordedTargetId(mapping: TableMapping, row: TargetRow, targetId: string): string {
  return mapping.rowTransform === "wafw_calendar_feed_token" ? str(row.profile_id) : targetId;
}

function isGlobalPackingTarget(target: TargetTableName): boolean {
  return ["containers", "packing_item_placements", "personal_items", "packing_item_status"].includes(target);
}

function packingYear(value: unknown): number {
  const year = Number(value);
  if (value == null || !Number.isInteger(year) || year < 2000 || year > 2100)
    throw new Error("Packing progress requires its explicit source year");
  return year;
}

async function runPersonalPackingTable(mapping: TableMapping, ports: RunnerPorts): Promise<TableResult> {
  if (!ports.validatePackingOwner || !ports.writeMappedRows || !ports.resolvePackingItemSlug)
    throw new Error("Canonical packing requires ownership, slug resolution and atomic mapped writes");
  const personal = mapping.targetTable === "personal_items";
  const custom = mapping.sourceTable === "member_custom_packing_items";
  const expectedKey = personal
    ? "member_custom_packing_items"
    : custom
      ? "member_custom_packing_items:status"
      : "member_packing_items";
  if (
    (personal && !custom) ||
    (!personal && !custom && mapping.sourceTable !== "member_packing_items") ||
    (mapping.idMapKey ?? mapping.sourceTable) !== expectedKey
  )
    throw new Error("Canonical packing requires the supported source table and durable map key");
  const source = await ports.readSource(mapping.sourceTable);
  const auth = await ports.loadLookup("authuser:members");
  const prior = await ports.loadLookup(expectedKey);
  const categoryRows = personal ? await ports.readSource("packing_list_categories") : [];
  const categories = new Map(categoryRows.map((category) => [str(category.id), str(category.name)]));
  const itemIds = personal
    ? new Map<string, string>()
    : await ports.loadLookup(custom ? "member_custom_packing_items" : "packing_list_items");
  const warnings: string[] = [];
  if (personal)
    warnings.push(
      "Personal items are account-global across years; priority/cost/buy_location are retained as readable item notes; progress retains source year.",
    );
  const rows: TargetRow[] = [];
  const entries: { sourceUuid: string; targetId: string }[] = [];
  const keys = new Set<string>();
  let skipped = 0;
  for (const s of source) {
    const sid = str(s.id);
    if (!sid) throw new Error("Personal packing source row requires an id");
    if (prior.has(sid)) {
      skipped++;
      continue;
    }
    const owner = auth.get(str(s.user_id));
    if (!owner) {
      skipped++;
      warnings.push(`Skipped ${sid}: missing durable auth identity`);
      continue;
    }
    await ports.validatePackingOwner(owner);
    const year = packingYear(s.year);
    const id = generateUuid();
    let row: TargetRow;
    if (personal) {
      const category = categories.get(str(s.category_id));
      if (!str(s.name).trim() || !category)
        throw new Error(`Personal item ${sid} requires its source name and category`);
      const metadata = ["priority", "cost", "buy_location"]
        .filter((key) => s[key] != null)
        .map((key) => `Legacy ${key.replaceAll("_", " ")}: ${str(s[key])}`);
      row = {
        id,
        supabase_user_id: owner,
        name: s.name,
        category,
        notes: [str(s.notes), metadata.join("\n")].filter(Boolean).join("\n\n") || null,
      };
      if (s.created_at != null) row.created_at = s.created_at;
    } else {
      const itemId = itemIds.get(custom ? sid : str(s.item_id));
      if (!itemId) {
        skipped++;
        warnings.push(`Skipped ${sid}: no durable canonical item mapping`);
        continue;
      }
      const slug = await ports.resolvePackingItemSlug(custom ? "personal" : "camp", itemId, owner);
      const sourceStatus = str(s.status);
      if (!["review", "have", "need", "nope", "packed", "camp_has"].includes(sourceStatus))
        throw new Error(`Packing progress ${sid} has unsupported source status`);
      if (sourceStatus === "review") warnings.push(`Progress ${sid}: legacy review mapped to need; notes retained`);
      const key = JSON.stringify([owner, slug, year]);
      if (keys.has(key)) throw new Error(`Conflicting source progress for ${slug} in ${year}`);
      keys.add(key);
      row = {
        id,
        supabase_user_id: owner,
        slug,
        year,
        status: sourceStatus === "review" ? "need" : sourceStatus,
        member_notes:
          sourceStatus === "review"
            ? ["Not yet reviewed (imported from Waffles).", str(s.member_notes)].filter(Boolean).join("\n\n")
            : (s.member_notes ?? null),
      };
      if (s.updated_at != null) row.updated_at = s.updated_at;
    }
    rows.push(row);
    entries.push({ sourceUuid: sid, targetId: id });
  }
  const ids = rows.length ? await ports.writeMappedRows(mapping.targetTable, rows, expectedKey, entries) : [];
  if (ids.length !== rows.length) throw new Error("Canonical packing conflicts require reconciliation");
  return {
    targetTable: mapping.targetTable,
    sourceTable: mapping.sourceTable,
    read: source.length,
    inserted: ids.length,
    skipped,
    status: "done",
    warnings,
  };
}

async function runPackingTable(mapping: TableMapping, ports: RunnerPorts): Promise<TableResult> {
  if (!ports.validatePackingOwner || !ports.writeMappedRows)
    throw new Error("Global packing import requires ownership validation and atomic row/id-map writes");
  if (mapping.idStrategy.kind !== "auto" || mapping.fkRemaps.length || mapping.fanouts?.length)
    throw new Error("Global packing imports require generated ids and the supported ownership resolver");
  if (mapping.targetTable === "personal_items" || mapping.targetTable === "packing_item_status")
    return runPersonalPackingTable(mapping, ports);
  const expectedSource = mapping.targetTable === "containers" ? "pack_bins" : "pack_bin_items";
  if (mapping.sourceTable !== expectedSource || (mapping.idMapKey && mapping.idMapKey !== expectedSource))
    throw new Error("Global packing imports require their supported source table and durable map key");
  const source = await ports.readSource(mapping.sourceTable);
  const auth = await ports.loadLookup("authuser:members");
  const prior = await ports.loadLookup(mapping.idMapKey ?? mapping.sourceTable);
  const warnings: string[] = [];
  const containersTarget = mapping.targetTable === "containers";
  if (containersTarget)
    warnings.push(
      "ADR-103: transport_type and sort_order dropped; all containers, including empty bins, are visible in every year.",
    );
  const bins = containersTarget ? source : await ports.readSource("pack_bins");
  const binById = new Map(bins.map((bin) => [str(bin.id), bin]));
  const containerIds = containersTarget ? new Map<string, string>() : await ports.loadLookup("pack_bins");
  const items = containersTarget ? [] : await ports.readSource("packing_list_items");
  const custom = containersTarget ? [] : await ports.readSource("member_custom_packing_items");
  const progress = containersTarget ? [] : await ports.readSource("member_packing_items");
  const itemsById = new Map(items.map((item) => [str(item.id), item]));
  const customById = new Map(custom.map((item) => [str(item.id), item]));
  const campIds = containersTarget ? new Map<string, string>() : await ports.loadLookup("packing_list_items");
  const personalIds = containersTarget
    ? new Map<string, string>()
    : await ports.loadLookup("member_custom_packing_items");
  const rows: TargetRow[] = [];
  const entries: { sourceUuid: string; targetId: string }[] = [];
  const placementKeys = new Set<string>();
  let skipped = 0;
  for (const s of source) {
    const sid = str(s.id);
    if (!sid) throw new Error("Packing source row requires an id");
    if (prior.has(sid)) {
      skipped++;
      continue;
    }
    const bin = containersTarget ? s : binById.get(str(s.bin_id));
    const owner = bin ? auth.get(str(bin.user_id)) : undefined;
    const containerId = containersTarget ? undefined : containerIds.get(str(s.bin_id));
    if (!owner || (!containersTarget && !containerId)) {
      skipped++;
      warnings.push(`Skipped ${sid}: missing durable auth identity or imported bin`);
      continue;
    }
    await ports.validatePackingOwner(owner, containerId);
    const id = generateUuid();
    let row: TargetRow;
    if (containersTarget) {
      if (typeof s.name !== "string" || !s.name.trim()) throw new Error(`Bin ${sid} requires a name`);
      row = { id, supabase_user_id: owner, name: s.name, type: "other" };
      if (s.created_at != null) row.created_at = s.created_at;
    } else {
      const year = Number(s.year);
      if (s.year == null || !Number.isInteger(year) || year < 2000 || year > 2100)
        throw new Error(`Placement ${sid} requires its explicit source year`);
      if (Boolean(s.item_id) === Boolean(s.custom_item_id))
        throw new Error(`Placement ${sid} must reference exactly one item`);
      const item = s.custom_item_id ? customById.get(str(s.custom_item_id)) : itemsById.get(str(s.item_id));
      if (s.custom_item_id && item?.user_id !== bin?.user_id)
        throw new Error(`Placement ${sid} references another member's custom item`);
      const mappedItemId = s.custom_item_id ? personalIds.get(str(s.custom_item_id)) : campIds.get(str(s.item_id));
      const slug =
        mappedItemId && ports.resolvePackingItemSlug
          ? await ports.resolvePackingItemSlug(s.custom_item_id ? "personal" : "camp", mappedItemId, owner)
          : "";
      if (!slug) {
        skipped++;
        warnings.push(`Skipped ${sid}: item has no canonical slug`);
        continue;
      }
      const key = JSON.stringify([owner, slug, year]);
      if (placementKeys.has(key)) throw new Error(`Conflicting source placements for ${slug} in ${year}`);
      placementKeys.add(key);
      const sourceProgress = s.custom_item_id
        ? item
        : progress.find(
            (entry) => entry.user_id === bin?.user_id && entry.item_id === s.item_id && Number(entry.year) === year,
          );
      if (sourceProgress?.status !== "packed")
        warnings.push(
          `Placement ${sid}: source status ${str(sourceProgress?.status) || "absent"} retained independently from bin assignment; reconcile before cutover`,
        );
      row = { id, supabase_user_id: owner, slug, year, container_id: containerId };
    }
    rows.push(row);
    entries.push({ sourceUuid: sid, targetId: id });
  }
  const ids = rows.length
    ? await ports.writeMappedRows(mapping.targetTable, rows, mapping.idMapKey ?? mapping.sourceTable, entries)
    : [];
  if (ids.length !== rows.length)
    throw new Error("Global packing conflicts require reconciliation; no source row may silently disappear");
  return {
    targetTable: mapping.targetTable,
    sourceTable: mapping.sourceTable,
    read: source.length,
    inserted: ids.length,
    skipped,
    status: "done",
    warnings,
  };
}

/** What the run's provision step learned about the source camp years (playa-0i3qp.11.5.13). */
export interface CampYearContext {
  /** Years whose opening was refused, with why: their rows are refused for every table. */
  refusedYears: RefusedYears;
  /** Set when the provision step itself failed: no year-keyed table may import this run. */
  failure: string | null;
  /**
   * Years whose camp-year rows wait for applications this run, with why (`campYearsWaitingYears`).
   * Read by the `member_camp_years` table only; empty for every other table.
   */
  campYearsWaiting: ReadonlyMap<number, string>;
}

/** What the run's first step returns (`provisionCampYears` / `resolveCampYears`). */
export interface ProvisionedCampYears {
  refused: Map<number, string>;
  warnings: string[];
}

const NO_PROVISIONED_YEARS: CampYearContext = { refusedYears: new Map(), failure: null, campYearsWaiting: new Map() };

/**
 * The year attribution for a table whose event the importer owns, or null for any other table.
 * Year-event tables take their year's event; annual-only tables are written with `event_id` NULL.
 * Either way a year whose opening was refused keeps its rows out.
 */
async function attributeTableYears(
  mapping: TableMapping,
  sourceRows: SourceRow[],
  ports: RunnerPorts,
  years: CampYearContext,
  warnings: string[],
): Promise<YearAttribution | null> {
  const table = mapping.targetTable;
  const annualOnly = ANNUAL_ONLY_TABLES.has(table);
  if (!isYearEventTable(table) && !annualOnly) return null;
  assertNoEventMapping(mapping);
  if (years.failure) throw new Error(`${table} was not imported: ${years.failure}`);
  // Attributed on the year the plan writes, and resolved for annual-only tables too, so a refused year
  // keeps their rows out even when the run opened no camp years.
  return attributeYearEvents(table, sourceRows, ports.resolveYearEvent, years.refusedYears, warnings, {
    yearOf: mappedYearOf(mapping),
    annualOnly,
  });
}

/**
 * A fan-out onto a table whose event the importer owns is attributed like a main row, on the year it
 * writes (its `yearColumn`), and written through the event-checked writer. Returns the rows sent to
 * the writer, minus the refused ones, and the ids it inserted.
 */
async function writeFanoutEventRows(
  f: FanoutMapping,
  rows: TargetRow[],
  idMap: IdMapWrite,
  ports: RunnerPorts,
  years: CampYearContext,
  warnings: string[],
): Promise<{ rows: TargetRow[]; insertedIds: string[] }> {
  assertNoEventMapping({ targetTable: f.targetTable, columns: f.columns, fkRemaps: [] });
  if (rows.length === 0) return { rows, insertedIds: [] };
  if (years.failure) throw new Error(`${f.targetTable} was not imported: ${years.failure}`);
  const attribution = await attributeYearEvents(
    f.targetTable,
    rows,
    ports.resolveYearEvent,
    years.refusedYears,
    warnings,
    {
      yearOf: (row) => row[f.yearColumn],
      annualOnly: ANNUAL_ONLY_TABLES.has(f.targetTable),
    },
  );
  let entries = attribution.rows.map((row) => ({
    sourceUuid: str(row.id),
    row: withYearEvent(row, str(row.id), attribution),
  }));
  if (f.targetTable === "dues_payments") {
    const tiers = await attributeDuesTierEvents(entries, ports.loadFeeTierEvents, warnings);
    entries = tiers.kept;
  }
  const kept = entries.map((entry) => entry.row);
  if (kept.length === 0) return { rows: kept, insertedIds: [] };
  if (!ports.writeYearEventRows) throw new Error(`${f.targetTable} migration requires the event-checked writer`);
  const sourceIds = entries.map((entry) => entry.sourceUuid);
  const guards = rowGuardEvents(attribution, kept, sourceIds);
  const checks = rowYearChecks(attribution, sourceIds);
  const written = await ports.writeYearEventRows(f.targetTable, kept, idMap, guards, checks);
  warnings.push(...changedYearWarnings(f.targetTable, checks, written.changedYears));
  warnings.push(...archivedWriteWarnings(attribution, guards, written.archivedEventIds));
  return { rows: kept, insertedIds: written.insertedIds };
}

async function runTable(
  mapping: TableMapping,
  orgId: string,
  ports: RunnerPorts,
  memberLookup: Map<string, string>,
  isMemberSource: boolean,
  emit: (event: ProgressEvent) => void,
  years: CampYearContext = NO_PROVISIONED_YEARS,
): Promise<TableResult> {
  // Auth provisioning + the supabase_user_id stamp are only correct when a member's profile id IS a
  // target auth user id — i.e. profiles uses `source_column` (source auth id already valid in the
  // target) or `auth_provisioned` (provision/link one and use the resolved id). Fail fast on a
  // misconfigured plan rather than importing profiles with fabricated auth ids (PLA-835).
  if (isMemberSource && mapping.idStrategy.kind !== "source_column" && mapping.idStrategy.kind !== "auth_provisioned") {
    throw new Error("profiles must use a source_column or auth_provisioned id strategy for auth provisioning");
  }

  if (isGlobalPackingTarget(mapping.targetTable)) return runPackingTable(mapping, ports);
  let sourceRows = await ports.readSource(mapping.sourceTable);
  const warnings: string[] = [];
  if (mapping.rowTransform === "wafw_base_dues_provider") {
    sourceRows = await prepareBaseDuesProvider(mapping, sourceRows, ports, warnings);
  }
  if (mapping.rowTransform === "wafw_scholarship_discount_code") {
    sourceRows = await prepareScholarshipDiscountCodes(sourceRows, ports);
  }
  if (mapping.rowTransform === "wafw_refund_event") {
    sourceRows = prepareRefundEvents(sourceRows, warnings);
  }
  if (mapping.rowTransform === "wafw_calendar_feed_token") {
    sourceRows = prepareCalendarFeedTokens(sourceRows, warnings);
  }
  // Keyed on the target, not an opt-in transform: no plan may write event-less rows for a year that
  // has an event, where no event reader would find them.
  const yearEvents = await attributeTableYears(mapping, sourceRows, ports, years, warnings);
  if (yearEvents) sourceRows = yearEvents.rows;
  // Rows dropped for an unresolved FK, by the year they hold: the wizard names them.
  const dropped: DroppedRows = new Map();
  if (mapping.rowTransform === "wafw_contract_template") {
    const source = sourceRows[0];
    if (source) {
      if (!ports.mergeContractTemplate)
        throw new Error("Contract template migration requires organization settings merge support");
      const fields = {
        camp_name: "campName",
        legal_entity: "legalEntity",
        logo_path: "logoUrl",
        address_lines: "addressLines",
        contract_footer_text: "footerText",
      };
      const template: Record<string, unknown> = {};
      for (const [sourceKey, targetKey] of Object.entries(fields))
        if (source[sourceKey] !== undefined) template[targetKey] = source[sourceKey];
      await ports.mergeContractTemplate(template);
    }
  }
  if (mapping.rowTransform === "wafw_document_content") {
    const sections = await ports.readSource("contract_sections");
    sourceRows = sourceRows.map((document) => {
      const published = document.is_active === true;
      if (published && (typeof document.created_at !== "string" || !Number.isFinite(Date.parse(document.created_at)))) {
        throw new Error("Active WAF documents require their source created_at timestamp for publication");
      }
      const migrated = {
        ...document,
        published_at: published ? document.created_at : null,
        requires_esignature: document.document_type === "required",
      };
      const matching = sections
        .filter((section) => section.document_id === document.id)
        .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) || str(a.id).localeCompare(str(b.id)));
      if (matching.length === 0) return migrated;
      return {
        ...migrated,
        source: "generated",
        html_content: {
          title: str(document.name ?? document.title),
          sections: matching.map((section) => ({
            id: str(section.id),
            heading: str(section.title),
            body: str(section.body_html),
            format: "html",
            required: true,
          })),
        },
      };
    });
  }
  const alreadyImported = await ports.loadLookup(mapping.idMapKey ?? mapping.sourceTable);

  // Deterministic target id per source row — computed once and reused for the lookup pre-seed, the
  // row build, and the recorded mapping.
  const targetIdBySource = new Map<string, string>();
  if (!isMemberSource) {
    for (const s of sourceRows) targetIdBySource.set(str(s.id), resolveTargetId(mapping, s));
  } else if (mapping.idStrategy.kind === "auth_provisioned") {
    // Fresh-target cutover: provision/link a target auth user for every member and key the profile on
    // the RESOLVED auth id, so profiles.id = supabase_user_id = a real target auth user and every
    // child `*_user_id` remaps to it. A member with no email or an unprovisionable one resolves to ""
    // and is skipped (its children skip too, never merge).
    const members = await provisionMembersForAuth(sourceRows, alreadyImported, ports, emit, mapping.idStrategy.column);
    for (const s of sourceRows) targetIdBySource.set(str(s.id), members.get(str(s.id)) ?? "");
  } else {
    // Legacy same-project path: a member's source `auth_user_id` is already a valid target auth id; only
    // members with no auth id (orphans) get one provisioned.
    const provisioned = await provisionOrphans(sourceRows, alreadyImported, ports, emit);
    // Two members must never write a profile with the same PK — dedupe, but deterministically: a
    // member with an explicit `auth_user_id` OWNS that id, so it claims first (pass 1) and an orphan's
    // provisioned link (pass 2) can't steal it regardless of source row order. Within a pass, first
    // wins. A dropped member resolves to "" and is skipped, so its children drop too (never merge).
    const claimedMemberIds = new Set<string>();
    for (const s of sourceRows) {
      const baseId = resolveTargetId(mapping, s);
      if (!baseId) continue;
      const tid = claimedMemberIds.has(baseId) ? "" : baseId;
      if (tid) claimedMemberIds.add(tid);
      targetIdBySource.set(str(s.id), tid);
    }
    for (const s of sourceRows) {
      const sid = str(s.id);
      if (targetIdBySource.has(sid)) continue; // an explicit-`auth_user_id` member, handled in pass 1
      const prov = provisioned.get(sid) ?? "";
      const tid = prov && !claimedMemberIds.has(prov) ? prov : "";
      if (tid) claimedMemberIds.add(tid);
      targetIdBySource.set(sid, tid);
    }
  }

  // Publish this run's member ids so a self-referential FK (referred_by) resolves in any order.
  // Members with no resolved id (unprovisionable orphans) are not seeded — they aren't imported.
  if (isMemberSource) for (const [sid, tid] of targetIdBySource) if (tid) memberLookup.set(sid, tid);

  // ── Main rows ──
  const autoCopy: AutoCopyContext = {
    consumed: consumedSourceColumns(mapping),
    target: targetColumnMeta(mapping.targetTable).autoCopyable,
  };
  const fkRemapLookups = await loadFkRemapLookups(mapping, ports);
  const rows: TargetRow[] = [];
  const mappings: { sourceUuid: string; targetId: string }[] = [];
  let skipped = 0;
  for (const s of sourceRows) {
    const sid = str(s.id);
    if (alreadyImported.has(sid)) {
      skipped++;
      continue;
    }
    const targetId = targetIdBySource.get(sid) ?? resolveTargetId(mapping, s);
    // An orphan member with no auth user (missing/duplicate email) has no id to write — skip it, and
    // its children skip too because its memberLookup entry was never seeded.
    if (isMemberSource && !targetId) {
      skipped++;
      continue;
    }
    const outcome = transformMain(mapping, s, orgId, memberLookup, fkRemapLookups, targetId, isMemberSource, autoCopy);
    if (outcome.kind === "skip") {
      skipped++;
      // A row dropped for an unresolved FK is named by year: the year it was attributed to, else the
      // year it would have been stored under (camp-year rows, before the writer).
      if (outcome.dropped) {
        const year = yearEvents ? yearEvents.yearBySource.get(sid) : outcome.dropped.year;
        if (year !== null && year !== undefined) {
          noteDropped(dropped, year, mapping.targetTable, `${outcome.dropped.column} did not resolve`, sid);
        }
      }
      continue;
    }
    // After the plan's mappings, so none of them can drop or overwrite the attributed event.
    const row = yearEvents ? withYearEvent(outcome.row, sid, yearEvents) : outcome.row;
    rows.push(row);
    mappings.push({ sourceUuid: sid, targetId: recordedTargetId(mapping, row, targetId) });
  }
  if (mapping.targetTable === "dues_payments") {
    const { kept } = await attributeDuesTierEvents(
      rows.map((row, i) => ({ sourceUuid: mappings[i]?.sourceUuid ?? "", row })),
      ports.loadFeeTierEvents,
      warnings,
    );
    skipped += rows.length - kept.length;
    const keptIds = new Set(kept.map((entry) => entry.sourceUuid));
    const keptMappings = mappings.filter((entry) => keptIds.has(entry.sourceUuid));
    rows.splice(0, rows.length, ...kept.map((entry) => entry.row));
    mappings.splice(0, mappings.length, ...keptMappings);
  }
  let insertedIds: string[];
  let writtenRows = rows.length;
  // Recorded by the writer, in the row transaction, for the rows it actually inserted.
  const idMap: IdMapWrite = { mapKey: mapping.idMapKey ?? mapping.sourceTable, entries: mappings };
  if (mapping.targetTable === "member_camp_years") {
    if (!ports.writeCampYearRows) throw new Error("Camp year migration requires the event participation writer");
    if ((mapping.fanouts ?? []).length > 0) throw new Error("Camp year rows cannot carry fan-outs");
    const ready = withoutWaitingYears(
      rows.map((row, i) => ({ sourceUuid: mappings[i]?.sourceUuid ?? "", row })),
      years.campYearsWaiting,
      warnings,
    );
    const written = await ports.writeCampYearRows(ready.entries, mapping.idMapKey ?? mapping.sourceTable);
    warnings.push(...droppedRowWarnings(dropped));
    warnings.push(...written.warnings);
    return {
      targetTable: mapping.targetTable,
      sourceTable: mapping.sourceTable,
      read: sourceRows.length,
      inserted: written.insertedIds.length,
      skipped: skipped + ready.held + written.refused,
      status: "done",
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }
  if (yearEvents && rows.length > 0) {
    if (!ports.writeYearEventRows)
      throw new Error(`${mapping.targetTable} migration requires the event-checked writer`);
    const sourceIds = mappings.map((entry) => entry.sourceUuid);
    const guards = rowGuardEvents(yearEvents, rows, sourceIds);
    const checks = rowYearChecks(yearEvents, sourceIds);
    const written = await ports.writeYearEventRows(mapping.targetTable, rows, idMap, guards, checks);
    insertedIds = written.insertedIds;
    warnings.push(...changedYearWarnings(mapping.targetTable, checks, written.changedYears));
    warnings.push(...archivedWriteWarnings(yearEvents, guards, written.archivedEventIds));
    const archived = new Set(written.archivedEventIds);
    const changed = new Set(written.changedYears);
    writtenRows = guards.filter((ids, i) => {
      const year = checks[i]?.year;
      if (year !== undefined && changed.has(year)) return false;
      return !ids.some((id) => id !== null && archived.has(id));
    }).length;
  } else insertedIds = rows.length === 0 ? [] : await ports.writeRows(mapping.targetTable, rows, idMap);
  const inserted = insertedIds.length;
  const insertedSet = new Set(insertedIds);
  // discount_codes.code is UNIQUE across every camp, so a conflict-ignored scholarship code leaves its
  // scholarship unlinked (no Givebutter identity for used/expire/refresh/delete). Never let that pass silently.
  if (mapping.rowTransform === "wafw_scholarship_discount_code" && inserted < rows.length)
    warnings.push(
      `${rows.length - inserted} scholarship promo code(s) already exist in PlayaOS and were not imported; their scholarships will have no linked Givebutter code. Rename or reconcile the codes, then re-run discount_codes and scholarships.`,
    );
  if (mapping.targetTable === "givebutter_widgets" && inserted < writtenRows)
    warnings.push(
      `${writtenRows - inserted} Givebutter widget(s) were not imported: PlayaOS already has a widget for that event or year, category and tier, and keeps it.`,
    );
  // memberLookup was seeded with every source member before the insert (so self-referential FKs
  // resolve in any order). Drop the members whose profile row was conflict-ignored this run: their
  // target id is a pre-existing profile we did NOT create, so a child must not resolve a member FK to
  // it (which could attach imported rows to a profile in another org). The member's prior-run mapping,
  // if any, lives in the id-map and is re-seeded on the next run.
  if (isMemberSource) {
    for (const m of mappings) if (!insertedSet.has(m.targetId)) memberLookup.delete(m.sourceUuid);
  }

  // ── Fan-outs ──
  // Generated for *every* source row (not just newly-inserted main rows) with their own idempotency
  // keyed by the parent member, so a fan-out whose write failed after the main row imported is
  // regenerated on a re-run instead of being lost.
  for (const f of mapping.fanouts ?? []) {
    if (isGlobalPackingTarget(f.targetTable)) throw new Error("Global packing cannot be written by a tenant fan-out");
    if (f.targetTable === "givebutter_widgets") throw new Error("Givebutter widgets cannot be written by a fan-out");
    const existing = await ports.loadLookup(fanoutKey(f));
    const fRows: TargetRow[] = [];
    const fanoutParent = new Map<string, string>();
    for (const s of sourceRows) {
      const sid = str(s.id);
      if (s[f.sourceColumn] == null || existing.has(sid)) continue;
      const parentId = targetIdBySource.get(sid) ?? memberLookup.get(sid);
      if (!parentId) {
        // Its parent did not import, so the fan-out row cannot: it is named under the year it would carry.
        const year = fanoutYear(s);
        if (year !== null) {
          noteDropped(dropped, year, f.targetTable, `its ${mapping.targetTable} parent did not import`, sid);
        }
        continue;
      }
      const row = buildFanoutRow(f, s, parentId, orgId);
      if (row === null) continue;
      fRows.push(row);
      fanoutParent.set(str(row.id), sid);
    }
    // Same rule as the main rows: the writer records, in the row transaction, only the fan-out rows it
    // actually inserted, so a conflict-dropped fan-out is re-attempted (and re-dropped) on a re-run
    // rather than wrongly recorded as done.
    const fIdMap: IdMapWrite = {
      mapKey: fanoutKey(f),
      entries: fRows.map((row) => ({ sourceUuid: fanoutParent.get(str(row.id)) ?? "", targetId: str(row.id) })),
    };
    if (ownsEventColumn(f.targetTable)) {
      await writeFanoutEventRows(f, fRows, fIdMap, ports, years, warnings);
    } else if (fRows.length > 0) await ports.writeRows(f.targetTable, fRows, fIdMap);
  }

  warnings.push(...droppedRowWarnings(dropped));
  return {
    targetTable: mapping.targetTable,
    sourceTable: mapping.sourceTable,
    read: sourceRows.length,
    inserted,
    skipped,
    status: "done",
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

/**
 * Camp-year rows minus those of a year still waiting for applications (`campYearsWaitingYears`),
 * with one warning per held year. A held row stays unmapped, so a later run writes it.
 */
function withoutWaitingYears(
  entries: { sourceUuid: string; row: TargetRow }[],
  waiting: ReadonlyMap<number, string>,
  warnings: string[],
): { entries: { sourceUuid: string; row: TargetRow }[]; held: number } {
  if (waiting.size === 0) return { entries, held: 0 };
  const heldByYear = new Map<number, number>();
  const kept = entries.filter(({ row }) => {
    const year = storedYear(row.year);
    if (year === null || !waiting.has(year)) return true;
    heldByYear.set(year, (heldByYear.get(year) ?? 0) + 1);
    return false;
  });
  for (const [year, count] of [...heldByYear].sort(([a], [b]) => a - b))
    warnings.push(`${count} camp year row(s) for ${year} were not imported: ${waiting.get(year)}.`);
  return { entries: kept, held: entries.length - kept.length };
}

export async function runMigration(
  plan: MappingPlan,
  orgId: string,
  ports: RunnerPorts,
  options: RunMigrationOptions = {},
): Promise<RunResult> {
  const { onProgress, only, signal, outOfTime } = options;
  const emit = (event: ProgressEvent): void => onProgress?.(event);

  const memberSource = plan.tables.find((t) => t.targetTable === "profiles")?.sourceTable;
  const ordered = plan.tables
    .filter((t) => t.enabled && (!only || only.has(t.targetTable)))
    .sort((a, b) => TARGET_ORDER.indexOf(a.targetTable) - TARGET_ORDER.indexOf(b.targetTable));

  // Seed the member→profile lookup from the id-map first, so children resolve member FKs even when
  // the profiles table itself is disabled this run (members were imported on an earlier run).
  const memberLookup = new Map<string, string>();
  if (memberSource) for (const [k, v] of await ports.loadLookup(memberSource)) memberLookup.set(k, v);

  emit({
    type: "run_started",
    tables: ordered.map((t) => ({ targetTable: t.targetTable, sourceTable: t.sourceTable })),
  });

  // The run's first steps, before any write: a plan finalize could not read a year for, and a run
  // from another project, which would write into the same org-wide id maps.
  assertResolvableRequirements(plan);
  await ports.checkImportOrigin?.();
  const runWarnings: string[] = [];
  const years = await provisionCampYears(plan, ports, signal?.aborted === true, runWarnings);
  // A prerequisite, even when the years could not open: the plan's non-year tables still import, and
  // finalize must know which tables this run used. A failure aborts the run before any table write.
  if (!signal?.aborted) await recordProvenance(plan, ports);
  const tables: TableResult[] = [];
  let remaining: TargetTableName[] = [];
  for (const [index, mapping] of ordered.entries()) {
    // The client disconnected — stop before doing more source reads / writes. Already-written rows
    // are mapped in the id-map, so a re-run resumes idempotently from where this left off.
    if (signal?.aborted) break;
    if (outOfTime?.()) {
      remaining = ordered.slice(index).map((t) => t.targetTable);
      runWarnings.push(
        `The import stopped before the time limit with ${remaining.length} table(s) not started. Press "Re-run incomplete" to continue.`,
      );
      break;
    }
    emit({ type: "table_started", targetTable: mapping.targetTable, sourceTable: mapping.sourceTable });
    try {
      // Only the profiles mapping itself is the member source; another mapping that reads the same source
      // table (the calendar feed tokens) is an ordinary child table resolving through the member map.
      const isMemberSource = mapping.sourceTable === memberSource && mapping.targetTable === "profiles";
      const tableYears =
        mapping.targetTable === "member_camp_years"
          ? { ...years, campYearsWaiting: await campYearsWaitingYears(plan, tables, ports) }
          : years;
      const result = await runTable(mapping, orgId, ports, memberLookup, isMemberSource, emit, tableYears);
      tables.push(result);
      emit({ type: "table_done", result });
    } catch (err) {
      // One table's failure (e.g. an FK `fail` policy, or a source/target IO error) must not abort
      // the whole run: record it as an error result and continue so the operator can re-run just the
      // failed tables afterwards.
      const error = err instanceof Error ? err.message : "Unknown error";
      const result: TableResult = {
        targetTable: mapping.targetTable,
        sourceTable: mapping.sourceTable,
        read: 0,
        inserted: 0,
        skipped: 0,
        status: "error",
        error,
      };
      tables.push(result);
      emit({ type: "table_error", targetTable: mapping.targetTable, sourceTable: mapping.sourceTable, error });
    }
  }

  const result: RunResult = {
    tables,
    ...(runWarnings.length > 0 ? { warnings: runWarnings } : {}),
    ...(remaining.length > 0 ? { remaining } : {}),
  };
  emit({ type: "run_done", result });
  return result;
}

/**
 * Record the run's provenance. A failure throws {@link RunPrerequisiteError}: a run whose year already
 * has a requirements marker would otherwise import a new mapping's rows that finalize never checks.
 */
async function recordProvenance(plan: MappingPlan, ports: RunnerPorts): Promise<void> {
  if (!ports.recordImportProvenance) return;
  try {
    await ports.recordImportProvenance(plan);
  } catch (err) {
    if (err instanceof RunPrerequisiteError) throw err;
    throw new RunPrerequisiteError(
      "provenance_unrecorded",
      `The import's source and tables could not be recorded (${err instanceof Error ? err.message : "unknown error"}). Nothing was imported. Run the import again.`,
    );
  }
}

/**
 * The run's first step, whatever `only` selects, because every year-keyed table reads its outcome
 * (playa-0i3qp.11.5.13). A plan that imports camp years opens every source year before any table
 * imports, so year-keyed rows of a first import find their year's event. Any other plan resolves the
 * years an earlier import provisioned, so a year whose event cannot take rows is refused even with
 * `member_camp_years` disabled. A failure is a run warning, and the year-keyed tables then fail.
 */
async function provisionCampYears(
  plan: MappingPlan,
  ports: RunnerPorts,
  aborted: boolean,
  warnings: string[],
): Promise<CampYearContext> {
  const importsYears = plan.tables.some((t) => t.targetTable === "member_camp_years" && t.enabled);
  const step = importsYears ? ports.provisionCampYears : ports.resolveCampYears;
  if (aborted || !step) return NO_PROVISIONED_YEARS;
  try {
    const provisioned = await step.call(ports);
    warnings.push(...provisioned.warnings);
    return { refusedYears: provisioned.refused, failure: null, campYearsWaiting: new Map() };
  } catch (err) {
    const failure = `the camp years could not be opened (${err instanceof Error ? err.message : "unknown error"})`;
    warnings.push(`Camp years were not opened: ${failure}. Year-keyed tables were not imported; re-run them.`);
    return { refusedYears: new Map(), failure, campYearsWaiting: new Map() };
  }
}
