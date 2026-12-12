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
import { assertKeyBindings, resolveMemberKey } from "./migration-key-bindings";
import { assertKeyOwnership } from "./migration-key-ownership";
import type { FanoutMapping, MappingPlan, TableMapping, TargetTableName } from "./migration-mapping-types";
import {
  assertCanonicalColumns,
  assertOwnedReferences,
  autoCopyTargets,
  keysWriting,
} from "./migration-owned-references";
import {
  applyInheritedEvent,
  applyYearEventParticipation,
  archivedChildren,
  dependsOnParticipation,
  type Entry,
  effectiveEvents,
  inheritedParentNoun,
  inheritsEvent,
  type LoadArchivedEvents,
  type LoadParentEvents,
  type LoadParticipations,
  memberYearKey,
  neededMembers,
  neededParticipations,
  participationKey,
} from "./migration-participation";
import { assertResolvableRequirements } from "./migration-requirements";
import { RunPrerequisiteError } from "./migration-run-errors";
import { canonicalRowFor, ownedReferenceColumns } from "./migration-target-schema";
import {
  generateUuid,
  isWafwPayerRequest,
  requirePayerRequestYear,
  resolveMemberFk,
  UnresolvedReferenceError,
} from "./migration-transforms";
import {
  ANNUAL_ONLY_TABLES,
  archivedWriteWarnings,
  assertNoEventMapping,
  attributeTierEvents,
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
  undatedEventLines,
  windowEventOf,
  withoutEventOrYear,
  withYearEvent,
  type YearAttribution,
  type YearRefusal,
} from "./migration-year-event";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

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
  /**
   * True when the source project is not the target project, so a source `auth_user_id` names an account
   * in a database the importing org does not control. Such ids must never become profile auth ids
   * (PLAT-01); only `auth_provisioned` is allowed.
   */
  sourceAuthIdsForeign?: boolean;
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
  /** The event of each fee tier in the org, for tiered rows that name one (`attributeTierEvents`). */
  loadFeeTierEvents?: LoadFeeTierEvents;
  /** Event participations among the given events and target profiles (`migration-participation`). */
  loadParticipations?: LoadParticipations;
  /** The event of each parent row a group C child names (`applyInheritedEvent`). */
  loadParentEvents?: LoadParentEvents;
  /** Of the given events, the archived ones (`applyInheritedEvent`): no participation can arrive there. */
  loadArchivedEvents?: LoadArchivedEvents;
  /**
   * Insert rows of a table whose event the importer owns, in one transaction that first takes the org
   * lock and then rechecks every row's events FOR SHARE, holding both to commit: `guards[i]` names
   * row i's (its own event and its year's, which an annual-only row does not store), else its
   * `event_id`. Rows with an event archived since it was resolved are not written; those event ids
   * come back in `archivedEventIds`. Under the year-ownership lock it also re-resolves `years[i]`,
   * row i's year and the event attribution read for it, and writes no row of a year whose event
   * changed since (`changedYears`), so a year mapped mid-run never gets annual rows. A group C child
   * stores no event of its own: the writer locks its parent and reads the parent's event in that
   * transaction, checks that event instead, and returns it per row in `rowEvents`. A row that needs
   * its event's operational window (`windowEventOf`) is not written while that event has no dates or
   * timezone; those event ids come back in `undatedEventIds`, and the rest of the table is written.
   */
  writeYearEventRows?: (
    table: TargetTableName,
    rows: TargetRow[],
    idMap: IdMapWrite,
    guards?: readonly (readonly (string | null)[])[],
    years?: readonly (RowYearCheck | null)[],
    /** Per row, the event a missing participation took off it (`Entry.annualFrom`), else null. */
    annualFrom?: readonly (string | null)[],
    /**
     * The id-map keys that import each parent `table` references (`keysWriting` of the run's plan),
     * which `runMigration` passes on every call. A check that a parent row is one this import wrote
     * reads only these keys; without them it finds none (fail closed).
     */
    parentKeys?: ParentKeys,
  ) => Promise<{
    insertedIds: string[];
    archivedEventIds: string[];
    changedYears: number[];
    rowEvents?: readonly (string | null)[];
    /** With `rowEvents`: every event each group C row was checked against (`inheritedEvents`). */
    inheritedChecks?: readonly (readonly string[])[];
    /**
     * Events found without dates or a timezone among those a row needs a window on
     * (`windowEventOf`); those rows are not written.
     */
    undatedEventIds?: string[];
    /**
     * Per row, the parent or member it names that is not in the org under the writer's locks (e.g.
     * "shift", "member"), else null; those rows are not written (`parent_missing`).
     */
    missingParents?: readonly (string | null)[];
    /**
     * Per row with an `annualFrom` event: true when its member's participation in that event exists
     * under the writer's locks; those rows are not written (`participation_arrived`).
     */
    participationArrived?: readonly boolean[];
  }>;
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
  ): Promise<{
    insertedIds: string[];
    refused: number;
    /** Of `refused`, the rows of a closed year (finalized in PlayaOS, or its event archived): never written by a re-run. */
    closed: number;
    warnings: string[];
  }>;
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
  /**
   * Rows not sent to the database: already imported (an idempotent re-run), dropped by a `skip_row` FK
   * policy, refused by a check, or left for a re-run (`notAttempted`). With `conflicts`,
   * `read = inserted + conflicts + skipped`.
   */
  skipped: number;
  /** Rows sent to the database that a PK conflict left out: the target row already existed. */
  conflicts?: number;
  /**
   * Every row of `skipped`, by reason code, so no row is skipped without one: already imported, excluded
   * by the plan's filter or a source transform, a refused year, an unresolved key or tier, a missing
   * participation, held for camp years, no event and no year, an undated or archived event, a camp year
   * whose event changed. The panel words them as "not attempted", apart from conflicts.
   */
  notAttempted?: Partial<Record<NotAttemptedReason, number>>;
  /**
   * On an `error` result: the table's own rows were committed before the error (a fan-out failed
   * after them), so its counts are real and a re-run finds them already imported.
   */
  writtenBeforeError?: boolean;
  /**
   * `done` when the table and its fan-outs wrote every row they could; `incomplete` when rows were
   * left unwritten and unmapped for a re-run to write (`unfinished` says which); `error` when it threw
   * (counts are zeroed, unless `writtenBeforeError`). "Re-run incomplete" re-runs every table that is
   * not `done`.
   */
  status: "done" | "incomplete" | "error";
  /** Sample failure message when {@link TableResult.status} is `error`. */
  error?: string;
  /** Source data a finished table deliberately did not import (e.g. unmapped provider selections). */
  warnings?: string[];
  /** Why an `incomplete` table left rows for a re-run: one line per held group. */
  unfinished?: string[];
  /** The codes of {@link TableResult.unfinished}, deduplicated and sorted, for the run ledger. */
  incompleteReasons?: IncompleteReason[];
}

/**
 * Why a table left rows for a re-run: a year camp years held for pending applications, camp years
 * failed this run, camp years never ran (the run stopped first), a deferred fan-out's write threw, or
 * a row's event needs dates first (`windowEventOf`).
 */
export type IncompleteReason =
  | RetryableReason
  | "camp_years_not_run"
  | "fanout_failed"
  | "fanout_parent_missing"
  | "year_underivable";

/** Why a row was not attempted (`TableResult.notAttempted`). */
export type NotAttemptedReason =
  | "held_year"
  | "camp_years_failed"
  | "no_annual_year"
  | "event_undated"
  | "event_archived"
  | "year_changed"
  | "fk_unresolved"
  | "fee_tier_missing"
  | "parent_missing"
  | "already_imported"
  | "member_unprovisioned"
  | "filtered_by_plan"
  | "no_participation"
  | "year_refused"
  | "year_closed"
  | "source_excluded"
  | "owner_unmapped"
  | "item_unmapped"
  | "camp_year_refused"
  | "participation_arrived"
  | "unclassified";

/**
 * Whether a row left unwritten for a reason can still be written (22, #2512 review). `retryable`: the
 * operator can fix it in the source or by re-running, so the row is left unmapped and its table is
 * `incomplete`. `final`: by design it is never written, so its table can be `done` (a warning at most).
 * No code mixes the two: each cause is split by whether it can change.
 *
 * This is also finalize's "not pending" set (`migration-year-pending.ts`), each final code for its
 * own reason: `already_imported` rows are in the id map; `filtered_by_plan` and `source_excluded`
 * rows are left out by the same {@link importableSourceRows}; `year_closed` rows belong to a year
 * finalize never evaluates (verified, or no import intent: PlayaOS finalizes or archives an imported
 * year only after finalize verified it), or are group C children under an archived event, which
 * finalize recomputes and lists as excluded (`inheritedEvents`, `archivedRows`). For a group C child
 * that code comes first: a missing parent, member or signer under an archived event is `year_closed`,
 * not `parent_missing` or `no_participation`, since nothing can be written into a read-only event.
 * Every retryable code is a row finalize counts as pending.
 * - `year_refused` / `camp_year_refused`: a missing, blocked or unresolved camp-year mapping, an
 *   invalid row or a rejected write. `year_closed`: the year is finalized in PlayaOS or its event,
 *   or an event a group C row inherits from or is checked against (a signature's document,
 *   application or participation), is archived.
 * - `event_archived`: the row's own event (its fee tier's) is archived while its year is open, so
 *   the operator re-points the row; the year's own event archived is `year_closed`.
 * - `parent_missing`: a row's parent or member is not in the org at write time. A re-run alone does
 *   not bring it back (a mapped parent's source row is skipped as `already_imported`), but finalize
 *   counts the unmapped child as pending, so it is the operator's to fix (restore the parent, or
 *   correct the mapping), then re-run: retryable, as `fk_unresolved` is.
 * - `participation_arrived`: a money row (fee assignment, scholarship) prepared annual because its
 *   member had no participation in its event, whose participation the writer then found under its
 *   locks. Written annual and mapped it would keep no event for good, so it is withheld unmapped and
 *   a re-run writes it with its event (22 F1).
 */
export const NOT_ATTEMPTED_DISPOSITION = {
  held_year: "retryable",
  camp_years_failed: "retryable",
  no_annual_year: "retryable",
  event_undated: "retryable",
  year_changed: "retryable",
  fk_unresolved: "retryable",
  fee_tier_missing: "retryable",
  parent_missing: "retryable",
  member_unprovisioned: "retryable",
  no_participation: "retryable",
  owner_unmapped: "retryable",
  item_unmapped: "retryable",
  unclassified: "retryable",
  event_archived: "retryable",
  year_refused: "retryable",
  camp_year_refused: "retryable",
  participation_arrived: "retryable",
  year_closed: "final",
  already_imported: "final",
  filtered_by_plan: "final",
  source_excluded: "final",
} as const satisfies Record<NotAttemptedReason, "retryable" | "final">;

/** The codes whose rows are never written (`final` in {@link NOT_ATTEMPTED_DISPOSITION}). */
export type FinalReason = {
  [R in NotAttemptedReason]: (typeof NOT_ATTEMPTED_DISPOSITION)[R] extends "final" ? R : never;
}[NotAttemptedReason];

type RetryableReason = {
  [R in NotAttemptedReason]: (typeof NOT_ATTEMPTED_DISPOSITION)[R] extends "retryable" ? R : never;
}[NotAttemptedReason];

const isRetryable = (reason: NotAttemptedReason): reason is RetryableReason =>
  NOT_ATTEMPTED_DISPOSITION[reason] === "retryable";

type NotAttempted = Map<NotAttemptedReason, number>;

function countNotAttempted(counts: NotAttempted, reason: NotAttemptedReason, rows: number): void {
  if (rows > 0) counts.set(reason, (counts.get(reason) ?? 0) + rows);
}

/** One held group: its reason code, and the line the operator reads. */
interface Unfinished {
  reason: IncompleteReason;
  line: string;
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
  ports: Pick<RunnerPorts, "loadLookup">,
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
    target: autoCopyTargets(mapping),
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

/** The lookups a table's FK remaps resolve through, as the runner reads them. */
export interface RowLookups {
  /** Source member id → profile id, from the profiles source's id map. */
  member: ReadonlyMap<string, string>;
  /** Each `table_id` remap's id map, by map key ({@link loadFkRemapLookups}). */
  tables: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

/**
 * Load {@link RowLookups} for `mapping` from the id maps, its members through `memberMapKey` (the
 * member key of the plan that ran it: `memberKeyFor`, or a requirement's `memberMapKey`). The
 * runner seeds its member lookup from the same id map and adds the members it writes this run, which
 * the id map holds once they are written. With no key, no member resolves, as in a run whose plan
 * maps no profiles.
 */
export async function loadRowLookups(
  memberMapKey: string | undefined,
  mapping: TableMapping,
  ports: Pick<RunnerPorts, "loadLookup">,
): Promise<RowLookups> {
  const needsMembers = mapping.fkRemaps.some((fk) => fk.resolveVia !== "table_id");
  const member = needsMembers && memberMapKey ? await ports.loadLookup(memberMapKey) : EMPTY_LOOKUP;
  return { member, tables: await loadFkRemapLookups(mapping, ports) };
}

/**
 * The main row the runner builds for `source` before its event checks: the same columns, FK remaps
 * and lookups (playa-0i3qp.11.5.13). Null when the runner builds none: the plan does not select the
 * row, a `skip_row` FK does not resolve (`fk_unresolved`), or a `fail` FK does not resolve (the
 * table errors). Finalize reads a group C child's parent references from this row, so it resolves
 * them exactly as a re-run would. It writes nothing.
 */
export function builtMainRow(mapping: TableMapping, source: SourceRow, lookups: RowLookups): TargetRow | null {
  const autoCopy: AutoCopyContext = {
    consumed: consumedSourceColumns(mapping),
    target: autoCopyTargets(mapping),
  };
  try {
    const outcome = transformMain(mapping, source, "", lookups.member, lookups.tables, "", false, autoCopy);
    return outcome.kind === "row" ? outcome.row : null;
  } catch (error) {
    if (error instanceof UnresolvedReferenceError) return null;
    throw error;
  }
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
/** Rows dropped for a cause, by the year they would hold; `null` for a row with no year to name. */
type DroppedRows = Map<number | null, Map<string, { table: string; reason: string; ids: string[] }>>;

/** How many dropped source ids a warning names before it summarizes the rest. */
const DROPPED_IDS_NAMED = 10;

function noteDropped(dropped: DroppedRows, year: number | null, table: string, reason: string, sourceId: string): void {
  const byCause = dropped.get(year) ?? new Map<string, { table: string; reason: string; ids: string[] }>();
  const key = `${table}:${reason}`;
  const entry = byCause.get(key) ?? { table, reason, ids: [] };
  byCause.set(key, { ...entry, ids: [...entry.ids, sourceId] });
  dropped.set(year, byCause);
}

/**
 * One warning per year, table and reason for the rows that hold a year planning, naming the source
 * ids, so the wizard says which rows to fix (or remove from the source) before the year completes.
 * Rows with no year come last, so no dropped row goes unnamed.
 */
function droppedRowWarnings(dropped: DroppedRows): string[] {
  return [...dropped]
    .sort(([a], [b]) => (a ?? Number.POSITIVE_INFINITY) - (b ?? Number.POSITIVE_INFINITY))
    .flatMap(([year, byCause]) =>
      [...byCause.values()].map(({ table, reason, ids }) => {
        const named = ids.slice(0, DROPPED_IDS_NAMED).join(", ");
        const rest = ids.length > DROPPED_IDS_NAMED ? ` and ${ids.length - DROPPED_IDS_NAMED} more` : "";
        const source = `(source ${named}${rest})`;
        return year === null
          ? `${ids.length} ${table} row(s) with no year were not imported because ${reason} ${source}. Import them, or remove them from the source.`
          : `${ids.length} ${table} row(s) for ${year} were not imported because ${reason} ${source}. Import them, or remove them from the source, before the year is finalized.`;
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
  const notAttempted: NotAttempted = new Map();
  for (const s of source) {
    const sid = str(s.id);
    if (!sid) throw new Error("Personal packing source row requires an id");
    if (prior.has(sid)) {
      skipped++;
      countNotAttempted(notAttempted, "already_imported", 1);
      continue;
    }
    const owner = auth.get(str(s.user_id));
    if (!owner) {
      skipped++;
      countNotAttempted(notAttempted, "owner_unmapped", 1);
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
        countNotAttempted(notAttempted, "item_unmapped", 1);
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
  return packingResult(mapping, { read: source.length, inserted: ids.length, skipped }, notAttempted, warnings);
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
  const notAttempted: NotAttempted = new Map();
  for (const s of source) {
    const sid = str(s.id);
    if (!sid) throw new Error("Packing source row requires an id");
    if (prior.has(sid)) {
      skipped++;
      countNotAttempted(notAttempted, "already_imported", 1);
      continue;
    }
    const bin = containersTarget ? s : binById.get(str(s.bin_id));
    const owner = bin ? auth.get(str(bin.user_id)) : undefined;
    const containerId = containersTarget ? undefined : containerIds.get(str(s.bin_id));
    if (!owner || (!containersTarget && !containerId)) {
      skipped++;
      countNotAttempted(notAttempted, "owner_unmapped", 1);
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
        countNotAttempted(notAttempted, "item_unmapped", 1);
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
  return packingResult(mapping, { read: source.length, inserted: ids.length, skipped }, notAttempted, warnings);
}

/** What the run's provision step learned about the source camp years (playa-0i3qp.11.5.13). */
export interface CampYearContext {
  /** Years whose opening was refused, with why: their rows are refused for every table. */
  refusedYears: RefusedYears;
  /** Set when the provision step itself failed: no year-keyed table may import this run. */
  failure: string | null;
  /**
   * Years whose camp-year rows wait for applications this run, with why (`campYearsWaitingYears`).
   * Empty until camp years run. The `member_camp_years` table holds those years' rows. Every later
   * participation-dependent row of them is held (`holdRows`).
   */
  campYearsWaiting: ReadonlyMap<number, string>;
  /**
   * The events of the `campYearsWaiting` years, each with its year and why it waits: a
   * participation-dependent row whose effective event (`effectiveEvents`) is one of them is held.
   */
  participationsWaiting: ReadonlyMap<string, WaitingEvent>;
  /**
   * Set when this run's camp years failed: every later participation-dependent row is held, with or
   * without an event (`holdRows`).
   */
  participationsFailure: string | null;
  /**
   * Participations whose camp-year row this run's camp years left unwritten for a retryable reason
   * (an invalid row, a database refusal), by participation key (`participationKey`), each with its
   * year and why. A participation-dependent row needing one of them is held (`holdRows`) before any
   * annual fallback: written annual and mapped, it would keep no event after the camp-year row is
   * repaired.
   */
  membersWaiting: ReadonlyMap<string, WaitingEvent>;
  /**
   * The same participations by member and year (`memberYearKey`), for a row with a year and no event:
   * the year's event may not exist yet, and the participation it needs is still the camp-year row's.
   */
  memberYearsWaiting: ReadonlyMap<string, WaitingEvent>;
}

/** An event whose participations camp years still have to write this run. */
export interface WaitingEvent {
  year: number;
  reason: string;
}

/** What `holdRows` reads: the events still waiting for participations, and whether camp years failed. */
type ParticipationHold = Pick<
  CampYearContext,
  "campYearsWaiting" | "participationsWaiting" | "participationsFailure" | "membersWaiting" | "memberYearsWaiting"
>;

/** What the run's first step returns (`provisionCampYears` / `resolveCampYears`). */
export interface ProvisionedCampYears {
  refused: Map<number, YearRefusal>;
  warnings: string[];
}

const NO_PROVISIONED_YEARS: CampYearContext = {
  refusedYears: new Map(),
  failure: null,
  campYearsWaiting: new Map(),
  participationsWaiting: new Map(),
  participationsFailure: null,
  membersWaiting: new Map(),
  memberYearsWaiting: new Map(),
};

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
  assertNoEventMapping(mapping);
  if (!isYearEventTable(table) && !annualOnly) return null;
  if (years.failure) throw new Error(`${table} was not imported: ${years.failure}`);
  // Attributed on the year the plan writes, and resolved for annual-only tables too, so a refused year
  // keeps their rows out even when the run opened no camp years.
  return attributeYearEvents(table, sourceRows, ports.resolveYearEvent, years.refusedYears, warnings, {
    yearOf: mappedYearOf(mapping),
    annualOnly,
  });
}

/** Who is preparing rows, for the `unfinished` line a held group gets (`holdRows`). */
interface HoldLabel {
  /** The held rows, e.g. "fee_assignments row(s) of profiles". */
  rows: string;
  /** The table a re-run writes them through. */
  rerun: TableMapping;
}

/**
 * Decide each row's event past its year, in the order the write sees it: a tiered row takes its
 * tier's (`attributeTierEvents`) and a group C child its parent's (`effectiveEvents`); a row whose
 * participations are still to come on that event is held (`holdRows`); a member-keyed row whose member
 * has no participation in it is refused or kept annual, and a group C child is cleared for its trigger
 * (`migration-participation`). Main rows and both fan-out paths come through here, so one event
 * decides both the hold and the participation check. Rows come back minus the held and refused ones.
 */
async function prepareEventRows(
  table: TargetTableName,
  entries: Entry[],
  ports: RunnerPorts,
  attribution: YearAttribution | null,
  hold: ParticipationHold,
  label: HoldLabel,
  warnings: string[],
): Promise<{ kept: Entry[]; unfinished: Unfinished[]; notAttempted: NotAttempted }> {
  const { kept: tiered } = await attributeTierEvents(table, entries, ports.loadFeeTierEvents, warnings);
  const { events: allEvents, parentEvents } = await effectiveEvents(table, tiered, ports.loadParentEvents);
  // A group C child under an archived event is final before the hold decides it (F7): held, it would
  // be coded retryable though no re-run can write it, while finalize excludes it.
  const closedChildren: string[] = [];
  const archived = await archivedChildren(
    table,
    tiered,
    ports.loadParentEvents,
    ports.loadArchivedEvents,
    warnings,
    parentEvents,
  );
  for (const [i, entry] of tiered.entries()) if (archived[i]) closedChildren.push(entry.sourceUuid);
  const closedFirst = closedChildren.length;
  const open = tiered.filter((_entry, i) => !archived[i]);
  const events = allEvents.filter((_event, i) => !archived[i]);
  // The year each row was attributed by, for a row with no event (`holdRows`); a child has none.
  const years = open.map((entry) => attribution?.yearBySource.get(entry.sourceUuid) ?? null);
  const held = holdRows(table, open, events, years, hold, label);
  const notAttempted: NotAttempted = new Map();
  countNotAttempted(notAttempted, "fee_tier_missing", entries.length - tiered.length);
  const heldReason = hold.participationsFailure !== null ? "camp_years_failed" : "held_year";
  countNotAttempted(notAttempted, heldReason, open.length - held.kept.length);
  const eventName = (eventId: string) => attribution?.events.get(eventId)?.name ?? "their event";
  const noAnnualYear: string[] = [];
  const participating = await applyYearEventParticipation(
    table,
    held.kept,
    ports.loadParticipations,
    eventName,
    warnings,
    noAnnualYear,
  );
  const children = await applyInheritedEvent(
    table,
    participating,
    ports.loadParentEvents,
    ports.loadParticipations,
    warnings,
    parentEvents,
    { load: ports.loadArchivedEvents, closed: closedChildren },
  );
  // Refused for a missing participation: by the year event's rule (less the no-year rows named in
  // `noAnnualYear`), or as a child whose member does not take part in its parent's event. A child
  // under an archived parent event is final instead: no participation can arrive there.
  const refusedByParticipation = held.kept.length - participating.length - rowsIn(noAnnualYear);
  const refusedChildren = participating.length - children.length - (closedChildren.length - closedFirst);
  countNotAttempted(notAttempted, "no_participation", refusedByParticipation + refusedChildren);
  countNotAttempted(notAttempted, "year_closed", closedChildren.length);
  // Last, on each row's final event: never submit a row its table's event-or-year CHECK refuses.
  const unfinished = [
    ...held.unfinished,
    ...noAnnualYear.map((line): Unfinished => ({ reason: "no_annual_year", line })),
  ];
  const { kept, line } = withoutEventOrYear(table, children);
  if (line) unfinished.push({ reason: "no_annual_year", line });
  countNotAttempted(notAttempted, "no_annual_year", children.length - kept.length + rowsIn(noAnnualYear));
  return { kept, unfinished, notAttempted };
}

/** The rows the `noAnnualYear` lines name, from each line's leading count. */
function rowsIn(lines: readonly string[]): number {
  return lines.reduce((sum, line) => sum + (Number.parseInt(line, 10) || 0), 0);
}

/**
 * Write rows of a table whose event the importer owns through the event-checked writer. With a year
 * attribution each row is also checked against its year's event (`rowGuardEvents`); a group C child
 * has none, and its trigger copies the parent's event.
 */
async function writeEventRows(
  table: TargetTableName,
  entries: readonly Entry[],
  idMap: IdMapWrite,
  ports: RunnerPorts,
  attribution: YearAttribution | null,
  warnings: string[],
): Promise<{ insertedIds: string[]; writtenRows: number; unfinished: Unfinished[]; notAttempted: NotAttempted }> {
  if (entries.length === 0) return { insertedIds: [], writtenRows: 0, unfinished: [], notAttempted: new Map() };
  if (!ports.writeYearEventRows) throw new Error(`${table} migration requires the event-checked writer`);
  const rows = entries.map((entry) => entry.row);
  const sourceIds = entries.map((entry) => entry.sourceUuid);
  const guards = attribution
    ? rowGuardEvents(
        attribution,
        rows,
        sourceIds,
        entries.map((entry) => entry.guards),
      )
    : rows.map((row) => [typeof row.event_id === "string" ? row.event_id : null]);
  // Each row's year is re-read under the year-ownership lock; a group C child has no year to check.
  const checks = attribution ? rowYearChecks(attribution, sourceIds) : undefined;
  const annualFrom = entries.map((entry) => entry.annualFrom ?? null);
  const written = await ports.writeYearEventRows(
    table,
    rows,
    idMap,
    guards,
    checks,
    annualFrom.some((id) => id !== null) ? annualFrom : undefined,
  );
  const arrived = written.participationArrived ?? [];
  const arrivedCount = arrived.filter(Boolean).length;
  if (arrivedCount > 0)
    warnings.push(
      `${arrivedCount} ${table} row(s) were not imported: their member's participation in their event was created while the import ran. Nothing was recorded for them; re-run ${table} to import them with their event.`,
    );
  if (checks) warnings.push(...changedYearWarnings(table, checks, written.changedYears));
  if (attribution) warnings.push(...archivedWriteWarnings(attribution, guards, written.archivedEventIds));
  const archived = new Set(written.archivedEventIds);
  const changed = new Set(written.changedYears);
  // Rows left for an undated event: a prerequisite, so the table stays `incomplete`, never rolled back.
  const undated = new Set(written.undatedEventIds ?? []);
  const windowEvents = rows.map((row) => windowEventOf(table, canonicalRowFor(table, row)));
  const eventName = (eventId: string) => attribution?.events.get(eventId)?.name ?? `event ${eventId}`;
  const unfinished: Unfinished[] = undatedEventLines(table, windowEvents, [...undated], eventName).map((line) => ({
    reason: "event_undated",
    line,
  }));
  // A group C child is checked against the events the writer read under lock (`inheritedEvents`).
  const inherited = written.rowEvents !== undefined;
  const checked: readonly (readonly (string | null)[])[] = inherited
    ? (written.inheritedChecks ?? (written.rowEvents ?? []).map((eventId) => [eventId]))
    : guards;
  const underArchived = (i: number) => (checked[i] ?? []).some((id) => id !== null && archived.has(id));
  if (inherited) warnings.push(...inheritedArchivedWarnings(table, checked, archived));
  // A child under an archived event is coded year_closed, so its missing parent or member is not
  // reported as something a re-run could fix.
  const missing = (written.missingParents ?? []).map((noun, i) => (inherited && underArchived(i) ? null : noun));
  warnings.push(...missingParentWarnings(table, missing));
  // Each row the writer withheld, under the first reason that applies (the writer's own filter order).
  const notAttempted: NotAttempted = new Map();
  // The year's own event (`guardBySource`) or an inherited parent's event archived closes the row's
  // year; only another event of its own (a fee tier's) archived is fixable.
  const closesYear = (i: number, eventId: string): boolean => {
    if (written.rowEvents) return true;
    const sourceId = sourceIds[i];
    return sourceId !== undefined && attribution?.guardBySource.get(sourceId) === eventId;
  };
  const withheldBy = (ids: readonly (string | null)[], i: number): NotAttemptedReason | null => {
    // A group C child under an archived event is final before anything else: nothing can be written
    // into a read-only event, so a missing parent, member or signer mismatch is no reason to re-run.
    if (inherited && underArchived(i)) return "year_closed";
    // The writer's first filter: the row's parent or member is not in the org.
    if (missing[i]) return "parent_missing";
    const year = checks?.[i]?.year;
    if (year !== undefined && changed.has(year)) return "year_changed";
    const windowEvent = windowEvents[i];
    if (windowEvent && undated.has(windowEvent)) return "event_undated";
    const archivedIds = ids.filter((id): id is string => id !== null && archived.has(id));
    if (archivedIds.length > 0) return archivedIds.some((id) => closesYear(i, id)) ? "year_closed" : "event_archived";
    return arrived[i] ? "participation_arrived" : null;
  };
  let writtenRows = 0;
  checked.forEach((ids, i) => {
    const reason = withheldBy(ids, i);
    if (reason) countNotAttempted(notAttempted, reason, 1);
    else writtenRows++;
  });
  return { insertedIds: written.insertedIds, writtenRows, unfinished, notAttempted };
}

/** One warning per missing parent kind, for the rows the writer left out (`parent_missing`). */
function missingParentWarnings(table: TargetTableName, missing: readonly (string | null)[]): string[] {
  const counts = new Map<string, number>();
  for (const parent of missing) if (parent) counts.set(parent, (counts.get(parent) ?? 0) + 1);
  return [...counts].map(([parent, count]) =>
    parent === PENDING_DELETION_MEMBER
      ? `${count} ${table} row(s) were not imported: their member's account deletion is pending. Re-run ${table} once the deletion is resolved.`
      : `${count} ${table} row(s) were not imported: their ${parent} is not in this organization. Restore the ${parent} or correct its mapping, then re-run ${table}.`,
  );
}

/**
 * The `missingParents` entry for a row whose member has a pending account deletion: the
 * `guard_deleting_account` trigger refuses the insert, which would roll back the whole table.
 */
export const PENDING_DELETION_MEMBER = "member pending deletion";

/** One warning for the group C children not written because their parent's event is archived. */
function inheritedArchivedWarnings(
  table: TargetTableName,
  checked: readonly (readonly (string | null)[])[],
  archived: ReadonlySet<string>,
): string[] {
  const refused = checked.filter((ids) => ids.some((id) => id !== null && archived.has(id))).length;
  if (refused === 0) return [];
  return [
    `${refused} ${table} row(s) were not imported: the event of their ${inheritedParentNoun(table)} is archived and read-only.`,
  ];
}

/**
 * A fan-out onto a table whose event the importer owns is attributed like a main row, on the year it
 * writes (its `yearColumn`), then by tier and participation, and written through the event-checked
 * writer. A child table, whose parent a fan-out cannot name, is refused. Returns the rows sent to the
 * writer, minus the refused ones, and the ids it inserted.
 */
async function writeFanoutEventRows(
  f: FanoutMapping,
  rows: TargetRow[],
  idMap: IdMapWrite,
  ports: RunnerPorts,
  years: CampYearContext,
  hold: ParticipationHold,
  label: HoldLabel,
  warnings: string[],
): Promise<{ rows: TargetRow[]; insertedIds: string[]; unfinished: Unfinished[] }> {
  if (inheritsEvent(f.targetTable)) throw new Error(`${f.targetTable} cannot be written by a fan-out`);
  assertNoEventMapping({ targetTable: f.targetTable, columns: f.columns, fkRemaps: [] });
  if (rows.length === 0) return { rows, insertedIds: [], unfinished: [] };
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
  const prepared = await prepareEventRows(
    f.targetTable,
    attribution.rows.map((row) => ({ sourceUuid: str(row.id), row: withYearEvent(row, str(row.id), attribution) })),
    ports,
    attribution,
    hold,
    label,
    warnings,
  );
  const entries = prepared.kept;
  const written = await writeEventRows(f.targetTable, entries, idMap, ports, attribution, warnings);
  // A fan-out row left for a retryable reason (a changed year, a missing tier) leaves its producer
  // `incomplete`, as a main row would: the producer's re-run regenerates it.
  const notAttempted: NotAttempted = new Map(prepared.notAttempted);
  // A fan-out row its year refused: retryable while the year is open (a blocked camp-year mapping),
  // final once it is closed, as for a main row.
  countNotAttempted(notAttempted, "year_refused", attribution.refusedRows.open);
  countNotAttempted(notAttempted, "year_closed", attribution.refusedRows.closed);
  for (const [reason, count] of written.notAttempted) countNotAttempted(notAttempted, reason, count);
  const unfinished = [...prepared.unfinished, ...written.unfinished];
  return {
    rows: entries.map((entry) => entry.row),
    insertedIds: written.insertedIds,
    unfinished: [...unfinished, ...retryableLeft(label.rows, label.rerun.targetTable, notAttempted, unfinished)],
  };
}

async function runTable(
  mapping: TableMapping,
  orgId: string,
  ports: RunnerPorts,
  memberLookup: Map<string, string>,
  isMemberSource: boolean,
  emit: (event: ProgressEvent) => void,
  years: CampYearContext = NO_PROVISIONED_YEARS,
  fanouts: FanoutGate = RUN_FANOUTS_NOW,
): Promise<TableResult> {
  // Auth provisioning + the supabase_user_id stamp are only correct when a member's profile id IS a
  // target auth user id — i.e. profiles uses `source_column` (source auth id already valid in the
  // target) or `auth_provisioned` (provision/link one and use the resolved id). Fail fast on a
  // misconfigured plan rather than importing profiles with fabricated auth ids (PLA-835).
  if (isMemberSource && mapping.idStrategy.kind !== "source_column" && mapping.idStrategy.kind !== "auth_provisioned") {
    throw new Error("profiles must use a source_column or auth_provisioned id strategy for auth provisioning");
  }
  // A foreign source's auth ids are attacker-controlled (PLAT-01): never trust them as target auth ids.
  if (isMemberSource && mapping.idStrategy.kind === "source_column" && ports.sourceAuthIdsForeign) {
    throw new Error("Importing from another Supabase project requires the auth_provisioned id strategy for profiles");
  }

  if (isGlobalPackingTarget(mapping.targetTable)) return runPackingTable(mapping, ports);
  let sourceRows = await ports.readSource(mapping.sourceTable);
  // Every row read is counted: the transforms and year attribution below only ever narrow the set.
  const read = sourceRows.length;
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
  const transformed = sourceRows.length;
  const alreadyImported = await ports.loadLookup(mapping.idMapKey ?? mapping.sourceTable);
  // A row already imported, or another mapping's row, is final whatever its year: it keeps that code
  // (`already_imported`, `filtered_by_plan`) and is never refused for its year, which would leave the
  // table incomplete forever. It stays in `sourceRows`, so its fan-outs are still regenerated.
  const isSettled = (s: SourceRow) => alreadyImported.has(str(s.id)) || !mappingSelectsRow(mapping, s);
  const yearEvents = await attributeTableYears(
    mapping,
    sourceRows.filter((s) => !isSettled(s)),
    ports,
    years,
    warnings,
  );
  if (yearEvents) {
    const attributed = new Set(yearEvents.rows);
    sourceRows = sourceRows.filter((s) => isSettled(s) || attributed.has(s));
  }
  const notAttempted: NotAttempted = new Map();
  countNotAttempted(notAttempted, "source_excluded", read - transformed);
  countNotAttempted(notAttempted, "year_refused", yearEvents?.refusedRows.open ?? 0);
  countNotAttempted(notAttempted, "year_closed", yearEvents?.refusedRows.closed ?? 0);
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

  // Deterministic target id per source row — computed once and reused for the lookup pre-seed, the
  // row build, and the recorded mapping. It holds real ids only: a row with none this run is absent,
  // never "", so a reader falls back to the durable id map (Copilot, #2512).
  const targetIdBySource = new Map<string, string>();
  const setTargetId = (sid: string, id: string | undefined) => {
    if (id) targetIdBySource.set(sid, id);
  };
  if (!isMemberSource) {
    for (const s of sourceRows) setTargetId(str(s.id), resolveTargetId(mapping, s));
  } else if (mapping.idStrategy.kind === "auth_provisioned") {
    // Fresh-target cutover: provision/link a target auth user for every member and key the profile on
    // the RESOLVED auth id, so profiles.id = supabase_user_id = a real target auth user and every
    // child `*_user_id` remaps to it. A member with no email or an unprovisionable one has no id and
    // is skipped (its children skip too, never merge). An already-imported member is not provisioned
    // again: its id is the one the id map recorded.
    const members = await provisionMembersForAuth(sourceRows, alreadyImported, ports, emit, mapping.idStrategy.column);
    for (const s of sourceRows) setTargetId(str(s.id), members.get(str(s.id)));
  } else {
    // Legacy same-project path: a member's source `auth_user_id` is already a valid target auth id; only
    // members with no auth id (orphans) get one provisioned.
    const provisioned = await provisionOrphans(sourceRows, alreadyImported, ports, emit);
    // Two members must never write a profile with the same PK — dedupe, but deterministically: a
    // member with an explicit `auth_user_id` OWNS that id, so it claims first (pass 1) and an orphan's
    // provisioned link (pass 2) can't steal it regardless of source row order. Within a pass, first
    // wins. A dropped member resolves to "" and is skipped, so its children drop too (never merge).
    const claimedMemberIds = new Set<string>();
    const explicit = new Set<string>();
    for (const s of sourceRows) {
      const baseId = resolveTargetId(mapping, s);
      if (!baseId) continue;
      explicit.add(str(s.id));
      if (claimedMemberIds.has(baseId)) continue;
      claimedMemberIds.add(baseId);
      setTargetId(str(s.id), baseId);
    }
    for (const s of sourceRows) {
      const sid = str(s.id);
      if (explicit.has(sid)) continue; // an explicit-`auth_user_id` member, handled in pass 1
      const prov = provisioned.get(sid);
      if (!prov || claimedMemberIds.has(prov)) continue;
      claimedMemberIds.add(prov);
      setTargetId(sid, prov);
    }
  }

  // Publish this run's member ids so a self-referential FK (referred_by) resolves in any order.
  // Members with no resolved id (unprovisionable orphans) are not seeded — they aren't imported.
  if (isMemberSource) for (const [sid, tid] of targetIdBySource) memberLookup.set(sid, tid);

  // ── Main rows ──
  const autoCopy: AutoCopyContext = {
    consumed: consumedSourceColumns(mapping),
    target: autoCopyTargets(mapping),
  };
  const fkRemapLookups = await loadFkRemapLookups(mapping, ports);
  const rows: TargetRow[] = [];
  const mappings: { sourceUuid: string; targetId: string }[] = [];
  let skipped = read - sourceRows.length;
  const planFiltered = new Set<string>();
  for (const s of sourceRows) {
    const sid = str(s.id);
    if (alreadyImported.has(sid)) {
      skipped++;
      countNotAttempted(notAttempted, "already_imported", 1);
      continue;
    }
    // A member's id comes only from this run's resolution; never from its source column.
    const targetId = isMemberSource ? targetIdBySource.get(sid) : resolveTargetId(mapping, s);
    // An orphan member with no auth user (missing/duplicate email) has no id to write — skip it, and
    // its children skip too because its memberLookup entry was never seeded.
    if (targetId === undefined) {
      skipped++;
      countNotAttempted(notAttempted, "member_unprovisioned", 1);
      continue;
    }
    const outcome = transformMain(mapping, s, orgId, memberLookup, fkRemapLookups, targetId, isMemberSource, autoCopy);
    if (outcome.kind === "skip") {
      skipped++;
      // A row dropped for an unresolved FK is named by year: the year it was attributed to, else the
      // year it would have been stored under (camp-year rows, before the writer).
      countNotAttempted(notAttempted, outcome.dropped ? "fk_unresolved" : "filtered_by_plan", 1);
      if (!outcome.dropped) planFiltered.add(sid);
      if (outcome.dropped) {
        const year = yearEvents ? yearEvents.yearBySource.get(sid) : outcome.dropped.year;
        noteDropped(dropped, year ?? null, mapping.targetTable, `${outcome.dropped.column} did not resolve`, sid);
      }
      continue;
    }
    // After the plan's mappings, so none of them can drop or overwrite the attributed event.
    const row = yearEvents ? withYearEvent(outcome.row, sid, yearEvents) : outcome.row;
    rows.push(row);
    mappings.push({ sourceUuid: sid, targetId: recordedTargetId(mapping, row, targetId) });
  }
  const unfinished: Unfinished[] = [];
  // The kept entries as prepared, so the write sees what a check cleared from a row (`Entry.guards`).
  let keptEntries: readonly Entry[] = [];
  const keepEntries = (kept: readonly Entry[]) => {
    keptEntries = kept;
    skipped += rows.length - kept.length;
    const keptIds = new Set(kept.map((entry) => entry.sourceUuid));
    const keptMappings = mappings.filter((entry) => keptIds.has(entry.sourceUuid));
    rows.splice(0, rows.length, ...kept.map((entry) => entry.row));
    mappings.splice(0, mappings.length, ...keptMappings);
  };
  if (yearEvents || inheritsEvent(mapping.targetTable)) {
    const prepared = await prepareEventRows(
      mapping.targetTable,
      entriesOf(rows, mappings),
      ports,
      yearEvents,
      years,
      { rows: `${mapping.targetTable} row(s)`, rerun: mapping },
      warnings,
    );
    unfinished.push(...prepared.unfinished);
    for (const [reason, count] of prepared.notAttempted) countNotAttempted(notAttempted, reason, count);
    keepEntries(prepared.kept);
  } else {
    // A table the event writer does not see still has its event-or-year CHECK.
    const checked = withoutEventOrYear(mapping.targetTable, entriesOf(rows, mappings));
    if (checked.line) unfinished.push({ reason: "no_annual_year", line: checked.line });
    countNotAttempted(notAttempted, "no_annual_year", rows.length - checked.kept.length);
    keepEntries(checked.kept);
  }
  let insertedIds: string[];
  let writtenRows = rows.length;
  // Recorded by the writer, in the row transaction, for the rows it actually inserted.
  const idMap: IdMapWrite = { mapKey: mapping.idMapKey ?? mapping.sourceTable, entries: mappings };
  if (mapping.targetTable === "member_camp_years") {
    if (!ports.writeCampYearRows) throw new Error("Camp year migration requires the event participation writer");
    if ((mapping.fanouts ?? []).length > 0) throw new Error("Camp year rows cannot carry fan-outs");
    const ready = withoutWaitingYears(entriesOf(rows, mappings), years.campYearsWaiting, unfinished);
    const written = await ports.writeCampYearRows(ready.entries, mapping.idMapKey ?? mapping.sourceTable);
    warnings.push(...droppedRowWarnings(dropped));
    warnings.push(...written.warnings);
    countNotAttempted(notAttempted, "held_year", ready.held);
    if (fanouts.onCampYearsUnwritten && written.refused > written.closed)
      fanouts.onCampYearsUnwritten(await unwrittenCampYears(ready.entries, mapping, ports, years.refusedYears));
    countNotAttempted(notAttempted, "camp_year_refused", written.refused - written.closed);
    countNotAttempted(notAttempted, "year_closed", written.closed);
    return tableResult(mapping, {
      read,
      inserted: written.insertedIds.length,
      skipped: skipped + ready.held + written.refused,
      conflicts: ready.entries.length - written.refused - written.insertedIds.length,
      notAttempted,
      warnings,
      unfinished,
    });
  }
  if ((yearEvents || inheritsEvent(mapping.targetTable)) && rows.length > 0) {
    const written = await writeEventRows(mapping.targetTable, keptEntries, idMap, ports, yearEvents, warnings);
    insertedIds = written.insertedIds;
    writtenRows = written.writtenRows;
    unfinished.push(...written.unfinished);
    // Withheld by the writer: not attempted, never a conflict.
    skipped += rows.length - writtenRows;
    for (const [reason, count] of written.notAttempted) countNotAttempted(notAttempted, reason, count);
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

  // ── Fan-outs ── (`runFanout`). One that needs this run's participations waits for them; either way
  // the same hold (`holdRows`) decides which of its rows are written.
  // A fan-out row references only a parent row that exists: one this run inserted, or one an earlier
  // run imported (the id map). Never the id this run computed for a row it did not insert (dropped by
  // an FK, withheld, or conflict-ignored onto a row it did not create).
  const parentIds = new Map(alreadyImported);
  for (const m of mappings) if (insertedSet.has(m.targetId)) parentIds.set(m.sourceUuid, m.targetId);
  const fanoutContext: FanoutContext = {
    mapping,
    sourceRows,
    parentIds,
    planFiltered,
    orgId,
    ports,
    years,
  };
  for (const f of mapping.fanouts ?? []) {
    if (fanouts.defer(f)) {
      fanouts.pending.push({ mapping, fanout: f, run: (hold) => runFanout(f, fanoutContext, hold) });
      continue;
    }
    let result: FanoutResult;
    try {
      result = await runFanout(f, fanoutContext, years);
    } catch (err) {
      // The main rows are already committed and mapped: the result keeps their counts, so an audit row
      // never shows 0 inserted when rows were inserted, and is an error for the fan-out.
      warnings.push(...droppedRowWarnings(dropped));
      const error = `${f.targetTable} fan-out failed after ${inserted} ${mapping.targetTable} row(s) were written: ${err instanceof Error ? err.message : "Unknown error"}`;
      return {
        ...tableResult(mapping, counts(warnings, [])),
        status: "error",
        error,
        writtenBeforeError: true,
      };
    }
    warnings.push(...result.warnings);
    unfinished.push(...result.unfinished);
  }

  warnings.push(...droppedRowWarnings(dropped));
  return tableResult(mapping, counts(warnings, unfinished));

  function counts(lines: string[], left: Unfinished[]) {
    return {
      read,
      inserted,
      skipped,
      conflicts: writtenRows - inserted,
      notAttempted,
      warnings: lines,
      unfinished: left,
    };
  }
}

/** Each row with the source id its mapping records; the two arrays are built in step. */
function entriesOf(rows: readonly TargetRow[], mappings: readonly { sourceUuid: string }[]): Entry[] {
  return rows.map((row, i) => {
    const mapped = mappings[i];
    if (!mapped || rows.length !== mappings.length)
      throw new Error("Import rows and their id mappings are out of step");
    return { sourceUuid: mapped.sourceUuid, row };
  });
}

/** A finished table's result: `incomplete` when it left rows for a re-run, else `done`. */
function tableResult(
  mapping: TableMapping,
  counts: {
    read: number;
    inserted: number;
    skipped: number;
    conflicts: number;
    notAttempted: NotAttempted;
    warnings: string[];
    unfinished: Unfinished[];
  },
): TableResult {
  const { warnings, unfinished, notAttempted: coded, ...rest } = counts;
  // Every skipped row carries a code. A remainder means a skip path the runner does not name yet:
  // reported as `unclassified`, never left without one (the tests assert there is none).
  const notAttempted = new Map(coded);
  const named = [...coded.values()].reduce((sum, n) => sum + n, 0);
  countNotAttempted(notAttempted, "unclassified", rest.skipped - named);
  const done: TableResult = {
    targetTable: mapping.targetTable,
    sourceTable: mapping.sourceTable,
    ...rest,
    status: "done",
    ...(notAttempted.size > 0 ? { notAttempted: Object.fromEntries(notAttempted) } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
  const rows = `${mapping.targetTable} row(s)`;
  return withUnfinished(done, [...unfinished, ...retryableLeft(rows, mapping.targetTable, notAttempted, unfinished)]);
}

/**
 * One `unfinished` line for each retryable code no line names yet, so a row the operator can still
 * write never leaves its table `done` (`NOT_ATTEMPTED_DISPOSITION`). The warnings name the rows.
 */
function retryableLeft(
  rows: string,
  rerun: TargetTableName,
  notAttempted: NotAttempted,
  unfinished: readonly Unfinished[],
): Unfinished[] {
  const named = new Set<string>(unfinished.map((u) => u.reason));
  return [...notAttempted]
    .filter((entry): entry is [RetryableReason, number] => isRetryable(entry[0]) && !named.has(entry[0]))
    .map(([reason, count]) => ({
      reason,
      line: `${count} ${rows} were not imported (${reason.replaceAll("_", " ")}). Nothing was recorded for them; fix the cause the warnings name, then re-run ${rerun}.`,
    }));
}

/** A packing table's result: `incomplete` when a retryable code left rows unwritten. */
function packingResult(
  mapping: TableMapping,
  counts: { read: number; inserted: number; skipped: number },
  notAttempted: NotAttempted,
  warnings: string[],
): TableResult {
  const result: TableResult = {
    targetTable: mapping.targetTable,
    sourceTable: mapping.sourceTable,
    ...counts,
    ...(notAttempted.size > 0 ? { notAttempted: Object.fromEntries(notAttempted) } : {}),
    status: "done",
    warnings,
  };
  return withUnfinished(result, retryableLeft(`${mapping.targetTable} row(s)`, mapping.targetTable, notAttempted, []));
}

/** `result` with `unfinished` added: `incomplete` once it has any, its reason codes merged. */
function withUnfinished(result: TableResult, unfinished: readonly Unfinished[]): TableResult {
  if (unfinished.length === 0) return result;
  const reasons = new Set([...(result.incompleteReasons ?? []), ...unfinished.map((u) => u.reason)]);
  return {
    ...result,
    status: "incomplete",
    unfinished: [...(result.unfinished ?? []), ...unfinished.map((u) => u.line)],
    incompleteReasons: [...reasons].sort(),
  };
}

interface FanoutContext {
  mapping: TableMapping;
  sourceRows: SourceRow[];
  /** Each parent row that exists, by source id: inserted this run or recorded in the id map. */
  parentIds: ReadonlyMap<string, string>;
  /** Source rows the plan's own filter excluded (`filtered_by_plan`): their fan-out rows are not either. */
  planFiltered: ReadonlySet<string>;
  orgId: string;
  ports: RunnerPorts;
  years: CampYearContext;
}

/** A fan-out held until this run's participations import (`dependsOnParticipation`). */
interface PendingFanout {
  mapping: TableMapping;
  fanout: FanoutMapping;
  /** Write it once camp years have run, holding back the rows `hold` covers (`holdRows`). */
  run: (hold: ParticipationHold) => Promise<FanoutResult>;
}

interface FanoutResult {
  warnings: string[];
  /**
   * Rows left for a re-run: held (`holdRows`), with no parent this run imported, or with no year to
   * derive. Their producer is `incomplete`, and a re-run of it regenerates them.
   */
  unfinished: Unfinished[];
}

/** Which fan-outs wait, and where they wait. The default runs every fan-out with its table. */
interface FanoutGate {
  defer: (f: FanoutMapping) => boolean;
  pending: PendingFanout[];
  /** Told the camp-year rows the camp-years table left unwritten, so later tables can hold on them. */
  onCampYearsUnwritten?: (rows: readonly UnwrittenCampYear[]) => void;
}

/** A camp-year row left unwritten for a retryable reason: its member and year. */
interface UnwrittenCampYear {
  profileId: string;
  year: number;
}

const RUN_FANOUTS_NOW: FanoutGate = { defer: () => false, pending: [] };

/**
 * Write one fan-out of a table. Generated for *every* source row (not just newly-inserted main rows)
 * with its own idempotency keyed by the parent member, so a fan-out whose write failed after the main
 * row imported is regenerated on a re-run instead of being lost.
 */
async function runFanout(
  f: FanoutMapping,
  { mapping, sourceRows, parentIds, planFiltered, orgId, ports, years }: FanoutContext,
  hold: ParticipationHold,
): Promise<FanoutResult> {
  const warnings: string[] = [];
  const dropped: DroppedRows = new Map();
  const underivable: string[] = [];
  if (isGlobalPackingTarget(f.targetTable)) throw new Error("Global packing cannot be written by a tenant fan-out");
  if (f.targetTable === "givebutter_widgets") throw new Error("Givebutter widgets cannot be written by a fan-out");
  const existing = await ports.loadLookup(fanoutKey(f));
  const fRows: TargetRow[] = [];
  const fEntries: { sourceUuid: string; targetId: string }[] = [];
  for (const s of sourceRows) {
    const sid = str(s.id);
    // A parent the plan's own filter excluded is never written, so neither is its fan-out row.
    if (s[f.sourceColumn] == null || existing.has(sid) || planFiltered.has(sid)) continue;
    const parentId = parentIds.get(sid);
    if (!parentId) {
      // Its parent did not import, so the fan-out row cannot: it is named under the year it would carry.
      noteDropped(dropped, fanoutYear(s), f.targetTable, `its ${mapping.targetTable} parent did not import`, sid);
      continue;
    }
    const row = buildFanoutRow(f, s, parentId, orgId);
    if (row === null) {
      underivable.push(sid);
      continue;
    }
    fRows.push(row);
    fEntries.push({ sourceUuid: sid, targetId: str(row.id) });
  }
  // Same rule as the main rows: the writer records, in the row transaction, only the fan-out rows it
  // actually inserted, so a conflict-dropped fan-out is re-attempted (and re-dropped) on a re-run
  // rather than wrongly recorded as done.
  const fIdMap: IdMapWrite = {
    mapKey: fanoutKey(f),
    entries: fEntries,
  };
  // A held row is not inserted, so the writer records no mapping for it and a re-run writes it.
  const label: HoldLabel = { rows: `${f.targetTable} row(s) of ${mapping.targetTable}`, rerun: mapping };
  const left = unwrittenFanoutRows(f, mapping, dropped, underivable);
  if (ownsEventColumn(f.targetTable)) {
    const written = await writeFanoutEventRows(f, fRows, fIdMap, ports, years, hold, label, warnings);
    return { warnings, unfinished: [...left, ...written.unfinished] };
  }
  // Every participation-dependent table is one whose event the importer owns.
  if (dependsOnParticipation(f.targetTable)) throw new Error(`${f.targetTable} must be written by the event writer`);
  const checked = withoutEventOrYear(
    f.targetTable,
    fRows.map((row) => ({ row })),
  );
  const ready = checked.kept.map((entry) => entry.row);
  if (ready.length > 0) await ports.writeRows(f.targetTable, ready, fIdMap);
  return {
    warnings,
    unfinished: [...left, ...(checked.line ? [{ reason: "no_annual_year" as const, line: checked.line }] : [])],
  };
}

/**
 * The fan-out rows a run could not build, as `unfinished` lines: rows whose parent did not import
 * (`fanout_parent_missing`, one line per year from `droppedRowWarnings`), and rows with no year to
 * derive (`year_underivable`). Both are written by a re-run of the producer once the source is fixed.
 */
function unwrittenFanoutRows(
  f: FanoutMapping,
  mapping: TableMapping,
  dropped: DroppedRows,
  underivable: readonly string[],
): Unfinished[] {
  const parentless = droppedRowWarnings(dropped).map(
    (line): Unfinished => ({ reason: "fanout_parent_missing", line: `${line} Then re-run ${mapping.targetTable}.` }),
  );
  if (underivable.length === 0) return parentless;
  const named = underivable.slice(0, DROPPED_IDS_NAMED).join(", ");
  const rest = underivable.length > DROPPED_IDS_NAMED ? ` and ${underivable.length - DROPPED_IDS_NAMED} more` : "";
  return [
    ...parentless,
    {
      reason: "year_underivable",
      line: `${underivable.length} ${f.targetTable} row(s) of ${mapping.targetTable} were not imported: no year could be derived (${f.yearFrom}) (source ${named}${rest}). Nothing was recorded for them; give the source rows a year, then re-run ${mapping.targetTable}.`,
    },
  ];
}

/**
 * The one rule for main rows, deferred fan-outs and fan-outs run with their table: a row a missing
 * participation refuses or makes annual (`dependsOnParticipation`) is not written while the
 * participations it needs are still to come. `events[i]` is row i's event as the write uses it
 * (`effectiveEvents`): its tier's, its parent's, else its own. `years[i]` is the year it was
 * attributed by, or null.
 *
 * - This run's camp years failed: every such row is held, with or without an event. A row can look
 *   event-less only because the step that would have given its year an event or its participations
 *   did not run, so its apparent event proves nothing.
 * - Its effective event is one camp years held (`participationsWaiting`): held.
 * - It has no event and its year is one camp years held (`campYearsWaiting`): held, as camp years
 *   have not finished that year.
 * - Otherwise camp years finished its year, in this run or an earlier one, and the row's event is
 *   final: an event-less row there is annual, needs no participation, and is written.
 *
 * A held row is left unwritten and unmapped, so a re-run writes it, and each held group is one
 * `unfinished` line.
 */
function holdRows(
  table: TargetTableName,
  entries: readonly Entry[],
  events: readonly (string | null)[],
  years: readonly (number | null)[],
  hold: ParticipationHold,
  { rows, rerun }: HoldLabel,
): { kept: Entry[]; unfinished: Unfinished[] } {
  if (!dependsOnParticipation(table) || entries.length === 0) return { kept: [...entries], unfinished: [] };
  if (hold.participationsFailure !== null)
    return {
      kept: [],
      unfinished: [
        {
          reason: "camp_years_failed",
          line: `${entries.length} ${rows} were not imported: they need this run's camp year participations, which did not import (${hold.participationsFailure}). Nothing was recorded for them; re-run ${rerun.targetTable} after camp years.`,
        },
      ],
    };
  const kept: Entry[] = [];
  const heldByYear = new Map<number, { count: number; reason: string }>();
  const heldByMember = new Map<number, number>();
  entries.forEach((entry, i) => {
    const waiting = heldScope(events[i] ?? null, years[i] ?? null, hold);
    if (waiting) {
      const group = heldByYear.get(waiting.year);
      heldByYear.set(waiting.year, { count: (group?.count ?? 0) + 1, reason: waiting.reason });
      return;
    }
    const member = waitingMember(table, entry.row, events[i] ?? null, years[i] ?? null, hold);
    if (member) {
      heldByMember.set(member.year, (heldByMember.get(member.year) ?? 0) + 1);
      return;
    }
    kept.push(entry);
  });
  const unfinished = [...heldByYear]
    .sort(([a], [b]) => a - b)
    .map(
      ([year, { count, reason }]): Unfinished => ({
        reason: "held_year",
        line: `${count} ${rows} for ${year} were not imported: their camp year ${year} participations are still to come, because ${reason}. Nothing was recorded for them; re-run ${rerun.targetTable} after camp years import ${year}.`,
      }),
    );
  for (const [year, count] of [...heldByMember].sort(([a], [b]) => a - b))
    unfinished.push({
      reason: "held_year",
      line: `${count} ${rows} for ${year} were not imported: their member's camp year ${year} row did not import, so the participation they need is still to come. Nothing was recorded for them; fix that row, then re-run member_camp_years and ${rerun.targetTable}.`,
    });
  return { kept, unfinished };
}

/**
 * The held camp year a row waits for, when camp years did not fail: its event's year when camp
 * years held that event, else, for a row with no event, its own year when camp years held it.
 * Undefined once camp years have finished the row's year (this run or earlier).
 */
function heldScope(eventId: string | null, year: number | null, hold: ParticipationHold): WaitingEvent | undefined {
  if (eventId !== null) return hold.participationsWaiting.get(eventId);
  if (year === null) return undefined;
  const reason = hold.campYearsWaiting.get(year);
  return reason === undefined ? undefined : { year, reason };
}

/**
 * Camp-year rows minus those of a year still waiting for applications (`campYearsWaitingYears`),
 * with one `unfinished` line per held year. A held row stays unmapped, so a later run writes it.
 */
function withoutWaitingYears(
  entries: { sourceUuid: string; row: TargetRow }[],
  waiting: ReadonlyMap<number, string>,
  unfinished: Unfinished[],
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
    unfinished.push({
      reason: "held_year",
      line: `${count} camp year row(s) for ${year} were not imported: ${waiting.get(year)}.`,
    });
  return { entries: kept, held: entries.length - kept.length };
}

/** Per parent table, the id-map keys that import its rows (`keysWriting`). */
export type ParentKeys = Readonly<Partial<Record<TargetTableName, readonly string[]>>>;

/** The keys importing each parent `table` references, under `plan` (#2512, A1). */
export function parentKeysOf(table: TargetTableName, plan: MappingPlan): ParentKeys {
  const parents = [...new Set(ownedReferenceColumns(table).values())];
  return Object.fromEntries(parents.map((parent) => [parent, [...keysWriting(parent, plan)].sort()]));
}

/** `ports` whose event-checked writer is handed the run plan's {@link parentKeysOf} for every table. */
function withParentKeys(plan: MappingPlan, ports: RunnerPorts): RunnerPorts {
  const write = ports.writeYearEventRows;
  if (!write) return ports;
  return {
    ...ports,
    writeYearEventRows: (table, rows, idMap, guards, years, annualFrom) =>
      write(table, rows, idMap, guards, years, annualFrom, parentKeysOf(table, plan)),
  };
}

export async function runMigration(
  plan: MappingPlan,
  orgId: string,
  givenPorts: RunnerPorts,
  options: RunMigrationOptions = {},
): Promise<RunResult> {
  const ports = withParentKeys(plan, givenPorts);
  const { onProgress, only, signal, outOfTime } = options;
  const emit = (event: ProgressEvent): void => onProgress?.(event);

  const ordered = plan.tables
    .filter((t) => t.enabled && (!only || only.has(t.targetTable)))
    .sort((a, b) => TARGET_ORDER.indexOf(a.targetTable) - TARGET_ORDER.indexOf(b.targetTable));

  emit({
    type: "run_started",
    tables: ordered.map((t) => ({ targetTable: t.targetTable, sourceTable: t.sourceTable })),
  });

  // The run's first steps, before any write: a plan finalize could not read a year for, and a run
  // from another project, which would write into the same org-wide id maps.
  assertResolvableRequirements(plan);
  assertCanonicalColumns(plan);
  assertKeyOwnership(plan);
  assertOwnedReferences(plan);
  // Across runs too: a key an earlier import bound to one table may not name another's rows (#2512).
  await assertKeyBindings(plan, ports.loadLookup);
  // The member map: the profiles mapping's own key, and only while it names profiles (#2512).
  const memberKey = await resolveMemberKey(plan, ports.loadLookup);
  await ports.checkImportOrigin?.();
  // Seed the member→profile lookup from the id-map first, so children resolve member FKs even when
  // the profiles table itself is disabled this run (members were imported on an earlier run).
  const memberLookup = new Map<string, string>();
  if (memberKey) for (const [k, v] of await ports.loadLookup(memberKey)) memberLookup.set(k, v);
  const runWarnings: string[] = [];
  const years = await provisionCampYears(plan, ports, signal?.aborted === true, runWarnings);
  // A prerequisite, even when the years could not open: the plan's non-year tables still import, and
  // finalize must know which tables this run used. A failure aborts the run before any table write.
  if (!signal?.aborted) await recordProvenance(plan, ports);
  const tables: TableResult[] = [];
  let remaining: TargetTableName[] = [];
  // Profiles import before camp years, which write the participations. A fan-out that a missing
  // participation refuses or makes annual waits until they have imported (`dependsOnParticipation`).
  const campYearsAt = ordered.findIndex((t) => t.targetTable === "member_camp_years");
  const pendingFanouts: PendingFanout[] = [];
  // What the later tables hold back for want of this run's participations (`holdRows`).
  let hold: ParticipationHold = {
    campYearsWaiting: new Map(),
    participationsWaiting: new Map(),
    participationsFailure: null,
    membersWaiting: new Map(),
    memberYearsWaiting: new Map(),
  };
  // Camp years outside this run (`only`, disabled, or a WAFW plan without them): the participations
  // still to come are read from the source and the id map, once before the run and again once the
  // member source has resolved this run's members, whose participation-dependent fan-outs wait for that.
  const campYearSource = campYearsAt === -1 ? campYearMapping(plan) : undefined;
  // The plan's one profiles mapping (`memberKeyFor` refused a second) is the member source.
  const memberSourceAt = ordered.findIndex((t) => t.targetTable === "profiles");
  const readHold = async () => {
    if (campYearSource) hold = await durableHold(hold, campYearSource, ports, memberLookup, years.refusedYears);
  };
  if (!signal?.aborted) await readHold();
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
      const isMemberSource = index === memberSourceAt;
      if (mapping.targetTable === "member_camp_years") {
        const campYearsWaiting = await campYearsWaitingYears(plan, tables, ports, years.refusedYears);
        hold = { ...hold, campYearsWaiting, participationsWaiting: await waitingEvents(campYearsWaiting, ports) };
      }
      // Camp years hold their waiting years; every later table holds its participation-dependent rows
      // of them, or all of them once camp years failed.
      const tableYears: CampYearContext = { ...years, ...hold };
      let unwritten: readonly UnwrittenCampYear[] = [];
      const gate: FanoutGate = {
        defer: (f) =>
          (index < campYearsAt || (campYearSource !== undefined && index === memberSourceAt)) &&
          dependsOnParticipation(f.targetTable),
        pending: pendingFanouts,
        onCampYearsUnwritten: (rows) => {
          unwritten = rows;
        },
      };
      const result = await runTable(mapping, orgId, ports, memberLookup, isMemberSource, emit, tableYears, gate);
      if (unwritten.length > 0) hold = { ...hold, ...(await waitingMembers(unwritten, ports)) };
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
      if (mapping.targetTable === "member_camp_years")
        hold = { ...hold, participationsFailure: `camp years failed: ${error}` };
    }
    if (index === campYearsAt) await runPendingFanouts(pendingFanouts.splice(0), tables, hold, emit);
    if (campYearSource && index === memberSourceAt) {
      await readHold();
      await runPendingFanouts(pendingFanouts.splice(0), tables, hold, emit);
    }
  }
  // Camp years never ran (the run stopped first): the held fan-outs stay unwritten and unmapped.
  for (const pending of pendingFanouts.splice(0))
    markUnfinished(tables, pending.mapping, [{ reason: "camp_years_not_run", line: heldFanoutWarning(pending) }], emit);

  const result: RunResult = {
    tables,
    ...(runWarnings.length > 0 ? { warnings: runWarnings } : {}),
    ...(remaining.length > 0 ? { remaining } : {}),
  };
  emit({ type: "run_done", result });
  return result;
}

/**
 * The event of each year camp years held, with the year and why: the hold reads a row's effective
 * event, not its stored year (`holdRows`). A held year with no live event has no participations to
 * wait for; its rows are annual or refused by attribution.
 */
async function waitingEvents(
  waiting: ReadonlyMap<number, string>,
  ports: RunnerPorts,
): Promise<Map<string, WaitingEvent>> {
  const events = new Map<string, WaitingEvent>();
  if (waiting.size === 0) return events;
  if (!ports.resolveYearEvent) throw new Error("Camp years require the camp year event lookup");
  for (const [year, reason] of waiting) {
    const resolution = await ports.resolveYearEvent(year);
    if (resolution.status === "mapped") events.set(resolution.event.id, { year, reason });
  }
  return events;
}

/**
 * The camp-year rows sent to the writer that it did not record, outside a closed year: refused for a
 * reason a fix and a re-run clear (an invalid row, a database refusal). Each row it wrote or met
 * already imported is in the id map once it returns.
 */
async function unwrittenCampYears(
  entries: readonly { sourceUuid: string; row: TargetRow }[],
  mapping: TableMapping,
  ports: RunnerPorts,
  refusedYears: RefusedYears,
): Promise<UnwrittenCampYear[]> {
  const mapped = await ports.loadLookup(mapping.idMapKey ?? mapping.sourceTable);
  return entries.flatMap(({ sourceUuid, row }) => {
    const year = storedYear(row.year);
    if (mapped.has(sourceUuid) || typeof row.user_id !== "string" || year === null) return [];
    return refusedYears.get(year)?.closed ? [] : [{ profileId: row.user_id, year }];
  });
}

/**
 * The mapping the camp-year rows import by: the plan's, else, for a WAFW source, the default one, as
 * finalize's pending check reads them (`migration-year-pending.ts`). A custom source has no camp years.
 */
function campYearMapping(plan: MappingPlan): TableMapping | undefined {
  const planned = plan.tables.find((t) => t.targetTable === "member_camp_years");
  if (planned || plan.sourceProfile !== "wafw") return planned;
  return WAFW_DEFAULT_PLAN.tables.find((t) => t.targetTable === "member_camp_years");
}

/**
 * The hold when camp years are not in this run: the participations of the source camp-year rows with
 * no id-map entry outside a closed year, the rows finalize counts as pending. A source that cannot
 * be read fails closed: every participation-dependent row is held, never written annual.
 */
async function durableHold(
  hold: ParticipationHold,
  mapping: TableMapping,
  ports: RunnerPorts,
  memberLookup: ReadonlyMap<string, string>,
  refusedYears: RefusedYears,
): Promise<ParticipationHold> {
  try {
    const rows = await unimportedCampYears(mapping, ports, memberLookup, refusedYears);
    return { ...hold, ...(await waitingMembers(rows, ports, "has not imported")) };
  } catch (err) {
    const error = err instanceof Error ? err.message : "Unknown error";
    return { ...hold, participationsFailure: `the camp year rows could not be read: ${error}` };
  }
}

/**
 * The source camp-year rows with no id-map entry, outside a closed year, each built as the runner
 * would write it, so its member and year are the ones the import stores. A row whose member does not
 * resolve has no profile, so no row needs its participation.
 */
async function unimportedCampYears(
  mapping: TableMapping,
  ports: RunnerPorts,
  memberLookup: ReadonlyMap<string, string>,
  refusedYears: RefusedYears,
): Promise<UnwrittenCampYear[]> {
  const source = importableSourceRows(mapping, await ports.readSource(mapping.sourceTable));
  const mapped = await ports.loadLookup(mapping.idMapKey ?? mapping.sourceTable);
  const fkRemapLookups = await loadFkRemapLookups(mapping, ports);
  const autoCopy: AutoCopyContext = {
    consumed: consumedSourceColumns(mapping),
    target: autoCopyTargets(mapping),
  };
  return source.flatMap((s) => {
    if (mapped.has(str(s.id))) return [];
    const built = transformMain(mapping, s, "", memberLookup, fkRemapLookups, "", false, autoCopy);
    if (built.kind !== "row") return [];
    const year = storedYear(built.row.year);
    if (typeof built.row.user_id !== "string" || year === null) return [];
    return refusedYears.get(year)?.closed ? [] : [{ profileId: built.row.user_id, year }];
  });
}

/**
 * The participation a row needs that this run's camp years left unwritten: by its event, or, for a
 * row with a year and no event, by member and year.
 */
function waitingMember(
  table: TargetTableName,
  row: TargetRow,
  eventId: string | null,
  year: number | null,
  hold: ParticipationHold,
): WaitingEvent | undefined {
  const found =
    eventId !== null
      ? neededParticipations(table, row, eventId).map((key) => hold.membersWaiting.get(key))
      : year !== null
        ? neededMembers(table, row).map((id) => hold.memberYearsWaiting.get(memberYearKey(id, year)))
        : [];
  return found.find((waiting) => waiting !== undefined);
}

/**
 * The participations of `rows`: under each year's camp-year event (`participationKey`), and by member
 * and year (`memberYearKey`) whether or not the year has an event.
 */
async function waitingMembers(
  rows: readonly UnwrittenCampYear[],
  ports: RunnerPorts,
  status = "did not import",
): Promise<Pick<ParticipationHold, "membersWaiting" | "memberYearsWaiting">> {
  const membersWaiting = new Map<string, WaitingEvent>();
  const memberYearsWaiting = new Map<string, WaitingEvent>();
  if (rows.length === 0) return { membersWaiting, memberYearsWaiting };
  if (!ports.resolveYearEvent) throw new Error("Camp years require the camp year event lookup");
  const events = new Map<number, string | null>();
  for (const { profileId, year } of rows) {
    if (!events.has(year)) {
      const resolution = await ports.resolveYearEvent(year);
      events.set(year, resolution.status === "mapped" ? resolution.event.id : null);
    }
    const waiting = { year, reason: `the member's camp year ${year} row ${status}` };
    memberYearsWaiting.set(memberYearKey(profileId, year), waiting);
    const eventId = events.get(year);
    if (eventId) membersWaiting.set(participationKey(eventId.toLowerCase(), profileId.toLowerCase()), waiting);
  }
  return { membersWaiting, memberYearsWaiting };
}

function heldFanoutWarning({ mapping, fanout }: PendingFanout): string {
  return `The ${fanout.targetTable} rows of ${mapping.targetTable} were not imported: they need this run's camp year participations, which did not import. Nothing was recorded for them; re-run ${mapping.targetTable} after camp years.`;
}

/** Add informational `warnings` to the result of `mapping`'s table, and re-announce it. */
function appendWarnings(
  tables: TableResult[],
  mapping: TableMapping,
  warnings: readonly string[],
  emit: (event: ProgressEvent) => void,
): void {
  if (warnings.length === 0) return;
  updateResult(tables, mapping, emit, (current) => ({
    ...current,
    warnings: [...(current.warnings ?? []), ...warnings],
  }));
}

/** Mark `mapping`'s table `incomplete` for rows its deferred fan-outs left unwritten, and re-announce it. */
function markUnfinished(
  tables: TableResult[],
  mapping: TableMapping,
  unfinished: readonly Unfinished[],
  emit: (event: ProgressEvent) => void,
): void {
  if (unfinished.length === 0) return;
  updateResult(tables, mapping, emit, (current) => withUnfinished(current, unfinished));
}

/** Replace a finished table's result; an errored table keeps its error. */
function updateResult(
  tables: TableResult[],
  mapping: TableMapping,
  emit: (event: ProgressEvent) => void,
  change: (current: TableResult) => TableResult,
): void {
  const i = tables.findIndex((t) => t.targetTable === mapping.targetTable && t.sourceTable === mapping.sourceTable);
  const current = tables[i];
  if (!current || current.status === "error") return;
  const result = change(current);
  tables.splice(i, 1, result);
  emit({ type: "table_done", result });
}

/**
 * Write the fan-outs held for camp years, now that they have run, through the same hold as every
 * other row (`holdRows`): with camp years failed it writes none of them, else it skips the rows of a
 * year camp years held. A held row, or a fan-out whose write threw, leaves its producer `incomplete`.
 */
async function runPendingFanouts(
  pending: readonly PendingFanout[],
  tables: TableResult[],
  hold: ParticipationHold,
  emit: (event: ProgressEvent) => void,
): Promise<void> {
  for (const held of pending) {
    try {
      const { warnings, unfinished } = await held.run(hold);
      appendWarnings(tables, held.mapping, warnings, emit);
      markUnfinished(tables, held.mapping, unfinished, emit);
    } catch (err) {
      const error = err instanceof Error ? err.message : "Unknown error";
      markUnfinished(
        tables,
        held.mapping,
        [
          {
            reason: "fanout_failed",
            line: `The ${held.fanout.targetTable} rows of ${held.mapping.targetTable} were not imported: ${error}. Nothing was recorded for them; re-run ${held.mapping.targetTable}.`,
          },
        ],
        emit,
      );
    }
  }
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
    return { ...NO_PROVISIONED_YEARS, refusedYears: provisioned.refused };
  } catch (err) {
    const failure = `the camp years could not be opened (${err instanceof Error ? err.message : "unknown error"})`;
    warnings.push(`Camp years were not opened: ${failure}. Year-keyed tables were not imported; re-run them.`);
    return { ...NO_PROVISIONED_YEARS, failure };
  }
}
