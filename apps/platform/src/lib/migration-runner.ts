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

import type {
  ColumnMapping,
  FanoutMapping,
  MappingPlan,
  TableMapping,
  TargetTableName,
} from "./migration-mapping-types";
import { targetColumnMeta } from "./migration-target-schema";
import { applyGenerator, applySplit, deriveFanoutYear, generateUuid, resolveMemberFk } from "./migration-transforms";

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
  "applications",
  "member_camp_years",
  "payments",
  "shelters",
  "dues_payments",
  "shelter_assignments",
  "fee_tiers",
  "fee_assignments",
  "givebutter_widgets",
  "important_dates",
  // Camp content / ops (parents before the rows that reference them).
  "packing_list_categories",
  "packing_list_items",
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
  "booking_links",
  "interview_bookings",
  "meetings",
  "meeting_date_options",
  "meeting_rsvps",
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
  "device_tokens",
  "dismissed_duplicates",
  "app_config",
  "application_audit_logs",
  "discounts_applied",
];

export interface RunnerPorts {
  /** All source rows for a table (the adapter paginates). */
  readSource(sourceTable: string): Promise<SourceRow[]>;
  /**
   * Insert target rows (chunked, conflict-ignore on the PK); returns the `id`s of the rows actually
   * inserted. A conflict-ignored row (its PK already existed) is absent from the result, so the runner
   * records an id-map entry only for rows it truly wrote.
   */
  writeRows(targetTable: TargetTableName, rows: TargetRow[]): Promise<string[]>;
  /** Record source→target id mappings for re-run skip + cross-run FK resolution (PLA-836). */
  recordMappings(mapKey: string, entries: { sourceUuid: string; targetId: string }[]): Promise<void>;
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
}

export interface RunResult {
  tables: TableResult[];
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
  | { type: "run_failed"; error: string };

export interface RunMigrationOptions {
  /** Called as the run progresses; the execute step streams these to the client. */
  onProgress?: (event: ProgressEvent) => void;
  /** Run only these target tables (others skipped) — powers "re-run failed tables". */
  only?: ReadonlySet<TargetTableName>;
  /** Aborts the run between tables when the client disconnects. */
  signal?: AbortSignal;
}

const str = (v: unknown): string => (v == null ? "" : String(v));

/** Apply a table's column mappings to one source row (FK + id columns are set separately). */
function applyColumns(columns: ColumnMapping[], source: SourceRow, orgId: string): TargetRow {
  const out: TargetRow = {};
  for (const c of columns) {
    switch (c.kind) {
      case "rename":
      case "copy":
        out[c.targetColumn] = source[c.sourceColumn] ?? null;
        break;
      case "split": {
        const parts = applySplit(c.transform, str(source[c.sourceColumn]));
        c.targetColumns.forEach((col, i) => {
          out[col] = parts[i] ?? "";
        });
        break;
      }
      case "constant":
        out[c.targetColumn] = c.value;
        break;
      case "generated":
        out[c.targetColumn] = applyGenerator(c.generator);
        break;
      case "org_id":
        out[c.targetColumn] = orgId;
        break;
      case "value_map": {
        const raw = source[c.sourceColumn];
        // A source null stays null (a nullable target column); an unmapped non-null value falls back.
        out[c.targetColumn] = raw == null ? null : (c.map[str(raw)] ?? c.fallback);
        break;
      }
      case "drop":
        break;
    }
  }
  return out;
}

function stampRouteOrg(row: TargetRow, orgId: string): void {
  delete row.orgId;
  row.org_id = orgId;
}

/**
 * Source columns a mapping consumes explicitly (columns, FK remaps, fan-outs, the id strategy).
 * Everything else falls through to the same-name target column via auto-copy.
 */
function consumedSourceColumns(mapping: TableMapping): Set<string> {
  const consumed = new Set<string>();
  for (const c of mapping.columns) {
    if (c.kind === "rename" || c.kind === "copy" || c.kind === "split" || c.kind === "drop") {
      consumed.add(c.sourceColumn);
    }
  }
  for (const fk of mapping.fkRemaps) consumed.add(fk.sourceColumn);
  for (const fan of mapping.fanouts ?? []) consumed.add(fan.sourceColumn);
  if (mapping.idStrategy.kind === "source_column" || mapping.idStrategy.kind === "auth_provisioned") {
    consumed.add(mapping.idStrategy.column);
  }
  return consumed;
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

type MainOutcome = { kind: "row"; row: TargetRow } | { kind: "skip" };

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
  for (const fk of mapping.fkRemaps) {
    // Member FKs resolve through the member map; table FKs through the referenced table's id-map.
    const lookup = fk.resolveVia === "table_id" ? (fkRemapLookups.get(fk.mapKey ?? "") ?? EMPTY_LOOKUP) : memberLookup;
    const res = resolveMemberFk(str(source[fk.sourceColumn]) || null, lookup, fk.onUnresolved);
    if (res.kind === "skip") return { kind: "skip" };
    row[fk.targetColumn] = res.value;
  }
  row.id = targetId;
  // A member profile links to its Supabase auth user: `profiles.id` is the WAFW auth user id (or the
  // one just provisioned for an orphan), and `supabase_user_id` must carry the same id for the
  // auth-link unique index to resolve logins/RLS (PLA-835). Snake-case key → remapped on insert.
  if (isMemberSource) row.supabase_user_id = targetId;
  return { kind: "row", row };
}

/** Build a fan-out junction row, or null when it can't be placed (year required but underivable). */
function buildFanoutRow(f: FanoutMapping, source: SourceRow, parentId: string, orgId: string): TargetRow | null {
  const year = deriveFanoutYear({
    year_joined: source.year_joined as number | string | null,
    created_at: source.created_at as string | null,
  });
  if (year == null) return null;
  const row = applyColumns(f.columns, source, orgId);
  stampRouteOrg(row, orgId);
  row[f.parentUserIdColumn] = parentId;
  row[f.yearColumn] = year;
  row.id = generateUuid();
  return row;
}

/** Map key for a fan-out target: keyed by the *parent member* source id (one fan-out per member). */
const fanoutKey = (f: FanoutMapping): string => `fanout:${f.targetTable}`;

/** Record id-map entries for the subset of built rows whose target id was actually inserted. */
async function recordInserted(
  ports: RunnerPorts,
  mapKey: string,
  built: { sourceUuid: string; targetId: string }[],
  insertedIds: ReadonlySet<string>,
): Promise<void> {
  if (insertedIds.size === 0 || built.length === 0) return;
  const recorded = built.filter((m) => insertedIds.has(m.targetId));
  if (recorded.length > 0) await ports.recordMappings(mapKey, recorded);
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

async function runTable(
  mapping: TableMapping,
  orgId: string,
  ports: RunnerPorts,
  memberLookup: Map<string, string>,
  isMemberSource: boolean,
  emit: (event: ProgressEvent) => void,
): Promise<TableResult> {
  // Auth provisioning + the supabase_user_id stamp are only correct when a member's profile id IS a
  // target auth user id — i.e. profiles uses `source_column` (source auth id already valid in the
  // target) or `auth_provisioned` (provision/link one and use the resolved id). Fail fast on a
  // misconfigured plan rather than importing profiles with fabricated auth ids (PLA-835).
  if (isMemberSource && mapping.idStrategy.kind !== "source_column" && mapping.idStrategy.kind !== "auth_provisioned") {
    throw new Error("profiles must use a source_column or auth_provisioned id strategy for auth provisioning");
  }

  const sourceRows = await ports.readSource(mapping.sourceTable);
  const alreadyImported = await ports.loadLookup(mapping.sourceTable);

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
      continue;
    }
    rows.push(outcome.row);
    mappings.push({ sourceUuid: sid, targetId });
  }
  const insertedIds = rows.length === 0 ? [] : await ports.writeRows(mapping.targetTable, rows);
  const inserted = insertedIds.length;
  const insertedSet = new Set(insertedIds);
  // Record an id-map entry only for rows the DB actually inserted. A conflict-ignored row (its target
  // PK already existed and wasn't ours) must NOT get a mapping — otherwise a re-run would treat that
  // source row as already-imported and skip it forever, silently dropping it.
  await recordInserted(ports, mapping.sourceTable, mappings, insertedSet);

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
    const existing = await ports.loadLookup(fanoutKey(f));
    const fRows: TargetRow[] = [];
    const fMappings: { sourceUuid: string; targetId: string }[] = [];
    for (const s of sourceRows) {
      const sid = str(s.id);
      if (s[f.sourceColumn] == null || existing.has(sid)) continue;
      const parentId = targetIdBySource.get(sid) ?? memberLookup.get(sid);
      if (!parentId) continue;
      const row = buildFanoutRow(f, s, parentId, orgId);
      if (row === null) continue;
      fRows.push(row);
      fMappings.push({ sourceUuid: sid, targetId: str(row.id) });
    }
    const fInsertedIds = fRows.length === 0 ? [] : await ports.writeRows(f.targetTable, fRows);
    // Same rule as the main rows: only record fan-out rows that were actually inserted, so a
    // conflict-dropped fan-out is re-attempted (and re-dropped) on a re-run rather than wrongly
    // recorded as done.
    await recordInserted(ports, fanoutKey(f), fMappings, new Set(fInsertedIds));
  }

  return {
    targetTable: mapping.targetTable,
    sourceTable: mapping.sourceTable,
    read: sourceRows.length,
    inserted,
    skipped,
    status: "done",
  };
}

export async function runMigration(
  plan: MappingPlan,
  orgId: string,
  ports: RunnerPorts,
  options: RunMigrationOptions = {},
): Promise<RunResult> {
  const { onProgress, only, signal } = options;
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

  const tables: TableResult[] = [];
  for (const mapping of ordered) {
    // The client disconnected — stop before doing more source reads / writes. Already-written rows
    // are mapped in the id-map, so a re-run resumes idempotently from where this left off.
    if (signal?.aborted) break;
    emit({ type: "table_started", targetTable: mapping.targetTable, sourceTable: mapping.sourceTable });
    try {
      const result = await runTable(mapping, orgId, ports, memberLookup, mapping.sourceTable === memberSource, emit);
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

  const result: RunResult = { tables };
  emit({ type: "run_done", result });
  return result;
}
