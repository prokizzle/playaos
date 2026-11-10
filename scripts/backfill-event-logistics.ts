import postgres, { type Sql, type TransactionSql } from "postgres";

import {
  addCount,
  type CountSink,
  type CountTally,
  createCountTally,
  type MappingCounts,
  type OrgReport,
  orgReports,
  retractMapped,
} from "./backfill-report-by-org";
import { inEventBackfillTransaction } from "./event-backfill-transaction";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const dryRunRollback = new Error("EVENT_LOGISTICS_BACKFILL_DRY_RUN");
const UUID_NAMESPACE = "90f48ba3-fb56-588b-9f4d-63ffbfce5db1";

interface Row {
  id: string;
  org_id: string;
  event_id: string | null;
  year?: number | null;
  source_json: string;
  [key: string]: unknown;
}

interface Report {
  /** Totals across every org this run scanned; cutover blocks on any org's unresolved mapping. */
  mappings: MappingCounts;
  requirements: { mapped: number; unresolved: number };
  cutover: { ready: boolean; unresolvedMappings: number };
  /** The same mapping and requirement counts per org (playa-0i3qp.11.80). */
  byOrg: Record<string, OrgReport & { requirements: RequirementCounts }>;
}

interface RequirementCounts {
  mapped: number;
  unresolved: number;
}

interface Source {
  table: string;
  parent?: { table: string; idColumn: string };
  profileColumn?: string;
  profileReferenceColumns?: string[];
  documentReferenceColumns?: string[];
  yearIsAmbiguous?: boolean;
}

interface SourceCursor {
  depth: number | null;
  orgId: string;
  id: string;
}

const ROOT_SOURCES: Source[] = [
  { table: "shifts" },
  { table: "member_checklist_progress", profileColumn: "user_id" },
  { table: "member_custom_checklist_items", profileColumn: "user_id" },
  { table: "shelters", profileColumn: "owner_user_id", profileReferenceColumns: ["rv_dues_payer_user_id"] },
  { table: "shelter_payer_requests", profileReferenceColumns: ["requester_id", "payer_id"] },
  { table: "sap_allocations" },
  { table: "sap_assignments", profileColumn: "user_id" },
  { table: "sap_day_allocations" },
  {
    table: "bike_rentals",
    profileColumn: "member_id",
    profileReferenceColumns: ["checked_out_by", "returned_to"],
    documentReferenceColumns: ["waiver_document_id"],
  },
  { table: "shopping_items" },
  { table: "member_commitments", profileColumn: "member_id" },
  { table: "member_add_ons", profileColumn: "member_id", profileReferenceColumns: ["attested_by"] },
  { table: "tasks", parent: { table: "tasks", idColumn: "parent_task_id" }, profileColumn: "assignee_id" },
  { table: "menu_items" },
  { table: "kitchen_daily_notes", profileReferenceColumns: ["created_by"] },
  // Legacy meetings carry a defaulted year but no scope marker. Require an explicit event_id
  // so a board or organization-wide meeting is not silently assigned to a festival.
  { table: "meetings", yearIsAmbiguous: true },
];

const CHILD_SOURCES: Source[] = [
  { table: "shift_signups", parent: { table: "shifts", idColumn: "shift_id" }, profileColumn: "user_id" },
  {
    table: "shelter_assignments",
    parent: { table: "shelters", idColumn: "shelter_id" },
    profileColumn: "user_id",
    profileReferenceColumns: ["invited_by"],
  },
  { table: "task_comments", parent: { table: "tasks", idColumn: "task_id" }, profileColumn: "user_id" },
  { table: "menu_ingredients", parent: { table: "menu_items", idColumn: "menu_item_id" } },
  {
    table: "meeting_date_options",
    parent: { table: "meetings", idColumn: "meeting_id" },
  },
  { table: "meeting_rsvps", parent: { table: "meetings", idColumn: "meeting_id" }, profileColumn: "user_id" },
];

const SOURCES = [...ROOT_SOURCES, ...CHILD_SOURCES];

function fingerprint(sourceJson: string): string {
  const source = JSON.parse(sourceJson) as Record<string, unknown>;
  delete source.event_id;
  delete source.updated_at;
  return createHash("sha256").update(JSON.stringify(source)).digest("hex");
}

function sourceRows(tx: TransactionSql, table: string, after: SourceCursor | null, limit = 100) {
  if (table === "tasks") {
    const depthPredicate = !after
      ? tx``
      : after.depth === null
        ? tx`WHERE task_depth.depth IS NULL AND (source.org_id, source.id) > (${after.orgId}, ${after.id})`
        : tx`WHERE task_depth.depth > ${after.depth} OR task_depth.depth IS NULL
          OR (task_depth.depth = ${after.depth} AND (source.org_id, source.id) > (${after.orgId}, ${after.id}))`;
    return tx<Row[]>`
      WITH RECURSIVE task_depth AS (
        SELECT id, org_id, 0 AS depth, ARRAY[id] AS path
        FROM public.tasks WHERE parent_task_id IS NULL
        UNION ALL
        SELECT child.id, child.org_id, parent.depth + 1, parent.path || child.id
        FROM public.tasks child
        JOIN task_depth parent ON parent.org_id = child.org_id AND parent.id = child.parent_task_id
        WHERE NOT child.id = ANY(parent.path)
      )
      SELECT source.*, task_depth.depth AS source_order_depth, to_jsonb(source)::text AS source_json
      FROM public.tasks AS source
      LEFT JOIN task_depth ON task_depth.org_id = source.org_id AND task_depth.id = source.id
      ${depthPredicate}
      ORDER BY task_depth.depth NULLS LAST, source.org_id, source.id
      LIMIT ${limit}`;
  }
  const keyPredicate = after ? tx`WHERE (source.org_id, source.id) > (${after.orgId}, ${after.id})` : tx``;
  return tx<Row[]>`
    SELECT source.*, to_jsonb(source)::text AS source_json
    FROM ${tx(table)} AS source
    ${keyPredicate}
    ORDER BY source.org_id, source.id
    LIMIT ${limit}`;
}

function cursorAfter(table: string, row: Row): SourceCursor {
  return {
    depth: table === "tasks" ? (row.source_order_depth as number | null) : null,
    orgId: row.org_id,
    id: row.id,
  };
}

interface CampYearEvent {
  target_event_id: string | null;
  status: string;
}

type CampYearEvents = Map<string, CampYearEvent>;

function campYearEvent(mappings: CampYearEvents, orgId: string, year: number) {
  return mappings.get(`${orgId}:${year}`) ?? null;
}

/** Where a legacy row lands. The callers downgrade it to unresolved after their own checks. */
interface ResolvedEvent {
  eventId: string | null;
  status: "mapped" | "unresolved" | "excluded";
  reason: string | null;
}

type ParentMapping = { event_id: string | null; status: string | null; blocking_reason: string | null } | null;

async function mappedParent(tx: TransactionSql, source: Source, row: Row, cache: Map<string, Promise<ParentMapping>>) {
  if (!source.parent) return null;
  const parentId = String(row[source.parent.idColumn]);
  const key = `${source.parent.table}:${row.org_id}:${parentId}`;
  let result = cache.get(key);
  if (!result) {
    result = tx<{ event_id: string | null; status: string | null; blocking_reason: string | null }[]>`
      SELECT parent.event_id, mapping.status, mapping.blocking_reason
      FROM ${tx(source.parent.table)} parent
      LEFT JOIN public.event_migration_mappings mapping
        ON mapping.source_table = ${source.parent.table}
        AND mapping.org_id = parent.org_id
        AND mapping.source_key = parent.id::text
      WHERE parent.org_id = ${row.org_id} AND parent.id = ${parentId}`.then((parentRows) => parentRows[0] ?? null);
    cache.set(key, result);
  }
  return result;
}

async function resolveEvent(
  tx: TransactionSql,
  source: Source,
  row: Row,
  campYearEvents: CampYearEvents,
  parentCache: Map<string, Promise<ParentMapping>>,
): Promise<ResolvedEvent> {
  if (source.parent && row[source.parent.idColumn] !== null && row[source.parent.idColumn] !== undefined) {
    const parent = await mappedParent(tx, source, row, parentCache);
    if (!parent) return { eventId: null, status: "unresolved" as const, reason: "parent_record_missing" };
    if (parent.status === "excluded" && parent.blocking_reason === "organization_wide_meeting") {
      return { eventId: null, status: "excluded" as const, reason: "organization_wide_meeting" };
    }
    if (!parent.event_id || parent.status === "unresolved") {
      return { eventId: null, status: "unresolved" as const, reason: "parent_event_scope_unresolved" };
    }
    if (row.year !== null && row.year !== undefined) {
      const childYearMapping = campYearEvent(campYearEvents, row.org_id, Number(row.year));
      if (childYearMapping?.status !== "mapped" || !childYearMapping.target_event_id) {
        return { eventId: parent.event_id, status: "unresolved" as const, reason: "child_year_event_mapping_missing" };
      }
      if (childYearMapping?.target_event_id && childYearMapping.target_event_id !== parent.event_id) {
        return { eventId: parent.event_id, status: "unresolved" as const, reason: "child_year_conflicts_with_parent" };
      }
    }
    if (row.event_id && row.event_id !== parent.event_id) {
      return { eventId: parent.event_id, status: "unresolved" as const, reason: "child_event_conflicts_with_parent" };
    }
    return { eventId: parent.event_id, status: "mapped" as const, reason: null };
  }

  const explicitEventId = row.event_id ? String(row.event_id) : null;
  let yearEventId: string | null = null;
  let yearMapping: CampYearEvent | null = null;
  if (row.year !== null && row.year !== undefined) {
    yearMapping = campYearEvent(campYearEvents, row.org_id, Number(row.year));
    yearEventId = yearMapping?.status === "mapped" ? yearMapping.target_event_id : null;
  }

  if (source.yearIsAmbiguous && !explicitEventId) {
    return {
      eventId: null,
      status: "unresolved" as const,
      reason: "meeting_scope_requires_explicit_event_or_organization_wide_exclusion",
    };
  }
  if (!source.yearIsAmbiguous && explicitEventId && yearEventId && explicitEventId !== yearEventId) {
    return {
      eventId: explicitEventId,
      status: "unresolved" as const,
      reason: "event_id_conflicts_with_year_provenance",
    };
  }
  const eventId = explicitEventId ?? yearEventId;
  if (!eventId) {
    return { eventId: null, status: "unresolved" as const, reason: "camp_year_event_mapping_missing" };
  }
  return { eventId, status: "mapped" as const, reason: null };
}

async function validEvents(tx: TransactionSql, targets: { org_id: string; event_id: string }[]) {
  if (targets.length === 0) return new Set<string>();
  const rows = await tx<{ org_id: string; event_id: string }[]>`
    SELECT event.org_id::text, event.id::text AS event_id
    FROM jsonb_to_recordset(${tx.json(targets)}::jsonb) AS target(org_id uuid, event_id uuid)
    JOIN public.events event ON event.org_id = target.org_id AND event.id = target.event_id`;
  return new Set(rows.map((row) => `${row.org_id}:${row.event_id}`));
}

async function eventParticipants(
  tx: TransactionSql,
  targets: { org_id: string; event_id: string; profile_id: string }[],
) {
  if (targets.length === 0) return new Set<string>();
  const rows = await tx<{ org_id: string; event_id: string; profile_id: string }[]>`
    SELECT participation.org_id::text, participation.event_id::text, participation.profile_id::text
    FROM jsonb_to_recordset(${tx.json(targets)}::jsonb) AS target(org_id uuid, event_id uuid, profile_id uuid)
    JOIN public.event_participations participation
      ON participation.org_id = target.org_id
      AND participation.event_id = target.event_id
      AND participation.profile_id = target.profile_id`;
  return new Set(rows.map((row) => `${row.org_id}:${row.event_id}:${row.profile_id}`));
}

async function taskSubtreeParticipationIssue(tx: TransactionSql, row: Row, eventId: string) {
  const rows = await tx<{ has_unrepresented_actor: boolean }[]>`
    WITH RECURSIVE task_tree AS (
      SELECT id FROM public.tasks
      WHERE org_id = ${row.org_id} AND id = ${row.id} AND event_id IS DISTINCT FROM ${eventId}
      UNION ALL
      SELECT child.id
      FROM public.tasks child
      JOIN task_tree parent ON child.parent_task_id = parent.id AND child.org_id = ${row.org_id}
    )
    SELECT EXISTS (
      SELECT 1
      FROM task_tree tree
      LEFT JOIN public.tasks task ON task.org_id = ${row.org_id} AND task.id = tree.id
      LEFT JOIN public.task_comments comment ON comment.org_id = ${row.org_id} AND comment.task_id = tree.id
      WHERE (task.assignee_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.event_participations participation
        WHERE participation.org_id = ${row.org_id} AND participation.event_id = ${eventId}
          AND participation.profile_id = task.assignee_id
      )) OR (comment.user_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.event_participations participation
        WHERE participation.org_id = ${row.org_id} AND participation.event_id = ${eventId}
          AND participation.profile_id = comment.user_id
      ))
    ) AS has_unrepresented_actor`;
  return rows[0]?.has_unrepresented_actor === true ? "task_subtree_actor_missing_same_event_participation" : null;
}

async function invalidLegacyReferences(tx: TransactionSql, source: Source, rows: Row[]) {
  const invalid = new Map<string, string>();
  const profileTargets = rows.flatMap((row) =>
    (source.profileReferenceColumns ?? [])
      .filter((column) => row[column])
      .map((column) => ({ org_id: row.org_id, row_id: row.id, reference_id: String(row[column]) })),
  );
  if (profileTargets.length > 0) {
    const valid = await tx<{ org_id: string; row_id: string; reference_id: string }[]>`
      SELECT target.org_id::text, target.row_id::text, target.reference_id::text
      FROM jsonb_to_recordset(${tx.json(profileTargets)}::jsonb) AS target(org_id uuid, row_id uuid, reference_id uuid)
      JOIN public.profiles profile
        ON profile.org_id = target.org_id AND profile.id = target.reference_id`;
    const validReferences = new Set(valid.map((row) => `${row.org_id}:${row.row_id}:${row.reference_id}`));
    for (const target of profileTargets) {
      if (!validReferences.has(`${target.org_id}:${target.row_id}:${target.reference_id}`)) {
        invalid.set(`${target.org_id}:${target.row_id}`, "profile_reference_missing_or_cross_org");
      }
    }
  }

  const documentTargets = rows.flatMap((row) =>
    (source.documentReferenceColumns ?? [])
      .filter((column) => row[column])
      .map((column) => ({ org_id: row.org_id, row_id: row.id, reference_id: String(row[column]) })),
  );
  if (documentTargets.length > 0) {
    const valid = await tx<{ org_id: string; row_id: string; reference_id: string }[]>`
      SELECT target.org_id::text, target.row_id::text, target.reference_id::text
      FROM jsonb_to_recordset(${tx.json(documentTargets)}::jsonb) AS target(org_id uuid, row_id uuid, reference_id uuid)
      JOIN public.documents document
        ON document.org_id = target.org_id AND document.id = target.reference_id`;
    const validReferences = new Set(valid.map((row) => `${row.org_id}:${row.row_id}:${row.reference_id}`));
    for (const target of documentTargets) {
      if (!validReferences.has(`${target.org_id}:${target.row_id}:${target.reference_id}`)) {
        invalid.set(`${target.org_id}:${target.row_id}`, "document_reference_missing_or_cross_org");
      }
    }
  }

  let referenceTable: "profiles" | "shift_types" | null = null;
  let referenceColumn: "signed_up_by_user_id" | "shift_type_id" | "created_by" | null = null;
  let reason: string | null = null;
  if (source.table === "shift_signups") {
    referenceTable = "profiles";
    referenceColumn = "signed_up_by_user_id";
    reason = "signup_actor_missing_or_cross_org";
  } else if (source.table === "shifts") {
    referenceTable = "shift_types";
    referenceColumn = "shift_type_id";
    reason = "shift_type_missing_or_cross_org";
  } else if (source.table === "meetings") {
    referenceTable = "profiles";
    referenceColumn = "created_by";
    reason = "meeting_creator_missing_or_cross_org";
  }
  if (!referenceTable || !referenceColumn || !reason) return invalid;
  const targets = rows
    .filter((row) => row[referenceColumn])
    .map((row) => ({ org_id: row.org_id, row_id: row.id, reference_id: String(row[referenceColumn]) }));
  if (targets.length === 0) return invalid;
  const valid = await tx<{ org_id: string; row_id: string }[]>`
    SELECT target.org_id::text, target.row_id::text
    FROM jsonb_to_recordset(${tx.json(targets)}::jsonb) AS target(org_id uuid, row_id uuid, reference_id uuid)
    JOIN ${tx(referenceTable)} reference
      ON reference.org_id = target.org_id AND reference.id = target.reference_id`;
  const validRows = new Set(valid.map((row) => `${row.org_id}:${row.row_id}`));
  for (const target of targets) {
    if (!validRows.has(`${target.org_id}:${target.row_id}`)) invalid.set(`${target.org_id}:${target.row_id}`, reason);
  }
  return invalid;
}

async function processSourceRow(
  tx: TransactionSql,
  source: Source,
  row: Row,
  resolved: Awaited<ReturnType<typeof resolveEvent>>,
  counts: CountSink,
  participantSet: Set<string>,
  invalidReferenceRows: Map<string, string>,
) {
  let status = resolved.status;
  let reason = resolved.reason;
  let canPropagateCandidate = true;
  if (source.table === "tasks" && resolved.eventId && row.event_id !== resolved.eventId) {
    const subtreeIssue = await taskSubtreeParticipationIssue(tx, row, resolved.eventId);
    if (subtreeIssue) {
      status = "unresolved";
      reason = subtreeIssue;
      canPropagateCandidate = false;
    }
  }
  if (status === "mapped" && resolved.eventId) {
    const badReference = invalidReferenceRows.get(`${row.org_id}:${row.id}`) ?? null;
    if (badReference) {
      status = "unresolved";
      reason = badReference;
    }
  }
  if (status === "mapped" && resolved.eventId && source.profileColumn) {
    const profileId = row[source.profileColumn];
    if (profileId && !participantSet.has(`${row.org_id}:${resolved.eventId}:${String(profileId)}`)) {
      status = "unresolved";
      reason = "same_event_participation_missing";
    }
  }

  if (status === "mapped" && resolved.eventId) {
    try {
      await tx.savepoint(async (sp) => {
        await sp`UPDATE ${sp(source.table)} SET event_id = ${resolved.eventId}
          WHERE org_id = ${row.org_id} AND id = ${row.id} AND event_id IS DISTINCT FROM ${resolved.eventId}`;
        await saveMapping(sp, source, row, resolved.eventId, "mapped", null);
      });
      addCount(counts, source.table, "mapped");
      return;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (!code || !["23503", "23505", "23514", "23P01"].includes(code)) throw error;
      status = "unresolved";
      reason = `canonical_scope_constraint_${code}`;
    }
  }
  if (canPropagateCandidate && status === "unresolved" && resolved.eventId && !row.event_id) {
    try {
      await tx.savepoint(async (sp) => {
        await sp`UPDATE ${sp(source.table)} SET event_id = ${resolved.eventId}
          WHERE org_id = ${row.org_id} AND id = ${row.id} AND event_id IS NULL`;
        await saveMapping(sp, source, row, resolved.eventId, "unresolved", reason);
      });
      addCount(counts, source.table, "unresolved");
      return;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (!code || !["23503", "23505", "23514", "23P01"].includes(code)) throw error;
      reason = `canonical_scope_constraint_${code}`;
    }
  }
  const savedStatus = await saveMapping(tx, source, row, resolved.eventId, status, reason);
  addCount(counts, source.table, savedStatus);
}

async function saveMapping(
  tx: TransactionSql,
  source: Source,
  row: Row,
  eventId: string | null,
  status: "mapped" | "unresolved" | "excluded",
  reason: string | null,
): Promise<"mapped" | "unresolved" | "excluded"> {
  const sourceFingerprint = fingerprint(row.source_json);
  let mappingEventId = eventId;
  let mappingStatus = status;
  let mappingReason = reason;
  const previous = await tx<
    { status: string; blocking_reason: string | null; source_fingerprint: string; target_event_id: string | null }[]
  >`
    SELECT status, blocking_reason, source_fingerprint, target_event_id
    FROM public.event_migration_mappings
    WHERE source_table = ${source.table} AND org_id = ${row.org_id} AND source_key = ${row.id}
    FOR UPDATE`;
  if (previous[0] && previous[0].status !== "unresolved" && previous[0].source_fingerprint !== sourceFingerprint) {
    throw new Error(`Source changed after mapping: ${source.table}/${row.org_id}/${row.id}`);
  }
  if (previous[0]?.status === "excluded" && previous[0].blocking_reason === "organization_wide_meeting") {
    mappingStatus = "excluded";
    mappingReason = "organization_wide_meeting";
    mappingEventId = null;
  }
  if (previous[0]?.status === "mapped" && previous[0].target_event_id !== mappingEventId) {
    throw new Error(`Target event changed after mapping: ${source.table}/${row.org_id}/${row.id}`);
  }
  const sourceData = JSON.parse(row.source_json) as Record<string, postgres.JSONValue>;
  const sourceSnapshot = ["member_checklist_progress", "member_custom_checklist_items"].includes(source.table)
    ? { created_at: sourceData.created_at ?? null, updated_at: sourceData.updated_at ?? null }
    : null;

  await tx`
    INSERT INTO public.event_migration_mappings (
      source_table, source_key, org_id, target_table, target_event_id,
      target_participation_event_id, target_participation_id, status, blocking_reason, source_fingerprint,
      source_snapshot
    ) VALUES (
      ${source.table}, ${row.id}, ${row.org_id}, 'events', ${mappingStatus === "excluded" ? null : mappingEventId},
      NULL, NULL, ${mappingStatus}, ${mappingReason}, ${sourceFingerprint}, ${sourceSnapshot === null ? null : tx.json(sourceSnapshot)}::jsonb
    )
    ON CONFLICT (source_table, org_id, source_key) DO UPDATE SET
      target_table = EXCLUDED.target_table,
      target_event_id = EXCLUDED.target_event_id,
      target_participation_event_id = NULL,
      target_participation_id = NULL,
      status = EXCLUDED.status,
      blocking_reason = EXCLUDED.blocking_reason,
      source_fingerprint = EXCLUDED.source_fingerprint,
      source_snapshot = CASE
        WHEN EXCLUDED.source_table IN ('member_checklist_progress', 'member_custom_checklist_items')
          THEN COALESCE(event_migration_mappings.source_snapshot, EXCLUDED.source_snapshot)
        ELSE NULL
      END,
      updated_at = now()`;
  return mappingStatus;
}

async function mapSource(tx: TransactionSql, source: Source, tally: CountTally, campYearEvents: CampYearEvents) {
  let after: SourceCursor | null = null;
  while (true) {
    const rows = await sourceRows(tx, source.table, after);
    if (rows.length === 0) break;
    const lastRow = rows.at(-1);
    if (!lastRow) break;
    after = cursorAfter(source.table, lastRow);
    const parentCache = new Map<string, Promise<ParentMapping>>();
    if (source.table === "tasks") {
      const checkedEvents = new Set<string>();
      const presentEvents = new Set<string>();
      const checkedParticipants = new Set<string>();
      const presentParticipants = new Set<string>();
      for (const row of rows) {
        const resolved = await resolveEvent(tx, source, row, campYearEvents, parentCache);
        if (resolved.eventId) {
          const key = `${row.org_id}:${resolved.eventId}`;
          if (!checkedEvents.has(key)) {
            const present = await validEvents(tx, [{ org_id: row.org_id, event_id: resolved.eventId }]);
            if (present.has(key)) presentEvents.add(key);
            checkedEvents.add(key);
          }
          if (!presentEvents.has(key)) {
            resolved.eventId = null;
            resolved.status = "unresolved";
            resolved.reason = "event_not_found_in_organization";
          }
        }
        const profileId = row.assignee_id ? String(row.assignee_id) : null;
        const participantKey = resolved.eventId && profileId ? `${row.org_id}:${resolved.eventId}:${profileId}` : null;
        if (resolved.status === "mapped" && resolved.eventId && profileId && participantKey) {
          if (!checkedParticipants.has(participantKey)) {
            const present = await eventParticipants(tx, [
              { org_id: row.org_id, event_id: resolved.eventId, profile_id: profileId },
            ]);
            if (present.has(participantKey)) presentParticipants.add(participantKey);
            checkedParticipants.add(participantKey);
          }
          if (!presentParticipants.has(participantKey)) {
            resolved.status = "unresolved";
            resolved.reason = "same_event_participation_missing";
          }
        }
        await processSourceRow(tx, source, row, resolved, tally.sinkFor(row.org_id), presentParticipants, new Map());
      }
      continue;
    }
    const stagedRows: { row: Row; resolved: Awaited<ReturnType<typeof resolveEvent>> }[] = [];
    for (const row of rows) {
      stagedRows.push({ row, resolved: await resolveEvent(tx, source, row, campYearEvents, parentCache) });
    }
    const validEventSet = await validEvents(
      tx,
      stagedRows.flatMap(({ row, resolved }) =>
        resolved.eventId ? [{ org_id: row.org_id, event_id: resolved.eventId }] : [],
      ),
    );
    for (const { row, resolved } of stagedRows) {
      if (resolved.eventId && !validEventSet.has(`${row.org_id}:${resolved.eventId}`)) {
        resolved.eventId = null;
        resolved.status = "unresolved";
        resolved.reason = "event_not_found_in_organization";
      }
    }
    const participantSet = await eventParticipants(
      tx,
      stagedRows.flatMap(({ row, resolved }) => {
        const profileId = source.profileColumn ? row[source.profileColumn] : null;
        return resolved.status === "mapped" && resolved.eventId && profileId
          ? [{ org_id: row.org_id, event_id: resolved.eventId, profile_id: String(profileId) }]
          : [];
      }),
    );
    const invalidReferenceRows = await invalidLegacyReferences(tx, source, rows);
    for (const { row, resolved } of stagedRows) {
      await processSourceRow(
        tx,
        source,
        row,
        resolved,
        tally.sinkFor(row.org_id),
        participantSet,
        invalidReferenceRows,
      );
    }
  }
}

async function snapshotRequirements(
  tx: TransactionSql,
  byOrg: Map<string, RequirementCounts>,
): Promise<RequirementCounts> {
  let mapped = 0;
  let unresolved = 0;
  const events = await tx<{ org_id: string; event_id: string }[]>`
    SELECT detail.org_id, detail.event_id
    FROM public.legacy_camp_year_details detail
    ORDER BY detail.org_id, detail.source_year`;
  for (const event of events) {
    const orgCounts = byOrg.get(event.org_id) ?? { mapped: 0, unresolved: 0 };
    byOrg.set(event.org_id, orgCounts);
    const items = await tx<
      {
        id: string;
        name: string;
        notes: string | null;
        priority: string | null;
        first_timer_only: boolean | null;
        sort_order: number | null;
        source_json: string;
      }[]
    >`
      SELECT item.id, item.name, item.notes, item.priority, item.first_timer_only, item.sort_order,
        jsonb_build_object('id', item.id, 'name', item.name, 'notes', item.notes,
          'priority', item.priority, 'first_timer_only', item.first_timer_only,
          'sort_order', item.sort_order)::text AS source_json
      FROM public.checklist_items item
      WHERE item.org_id = ${event.org_id}
      ORDER BY item.sort_order, item.id`;
    for (const item of items) {
      const sourceKey = `${event.event_id}:${item.id}`;
      const sourceFingerprint = fingerprint(item.source_json);
      const previous = await tx<{ source_fingerprint: string; status: string; blocking_reason: string | null }[]>`
        SELECT source_fingerprint, status, blocking_reason FROM public.event_migration_mappings
        WHERE source_table = 'event_requirements' AND org_id = ${event.org_id} AND source_key = ${sourceKey}
        FOR UPDATE`;
      if (previous[0] && previous[0].status !== "unresolved" && previous[0].source_fingerprint !== sourceFingerprint) {
        throw new Error(`Checklist template changed after snapshot: ${event.org_id}/${sourceKey}`);
      }
      const existing = await tx<
        {
          id: string;
          title: string;
          description: string | null;
          required: boolean;
          first_timer_only: boolean;
          completion_mode: string;
          template_version: number;
          sort_order: number;
        }[]
      >`
        SELECT id, title, description, required, first_timer_only, completion_mode, template_version, sort_order
        FROM public.event_requirements
        WHERE org_id = ${event.org_id} AND event_id = ${event.event_id}
          AND template_item_id = ${item.id} AND template_version = 1`;
      if (existing.length > 1) {
        unresolved += 1;
        orgCounts.unresolved += 1;
        await saveSnapshotMapping(
          tx,
          event.org_id,
          sourceKey,
          event.event_id,
          sourceFingerprint,
          "unresolved",
          "duplicate_template_snapshot_version",
        );
        continue;
      }
      const requirementId = existing[0]?.id ?? deterministicUuid(`${event.org_id}:${event.event_id}:${item.id}:v1`);
      const required = item.priority === "must";
      const firstTimerOnly = item.first_timer_only === true;
      const validTitle = await tx<{ valid: boolean }[]>`
        SELECT length(btrim(${item.name})) BETWEEN 1 AND 200 AS valid`;
      if (!validTitle[0]?.valid) {
        unresolved += 1;
        orgCounts.unresolved += 1;
        await saveSnapshotMapping(
          tx,
          event.org_id,
          sourceKey,
          event.event_id,
          sourceFingerprint,
          "unresolved",
          "event_requirement_title_invalid",
        );
        continue;
      }
      const snapshot = {
        title: item.name,
        description: item.notes,
        required,
        first_timer_only: firstTimerOnly,
        completion_mode: "self_attest",
        template_version: 1,
        sort_order: item.sort_order ?? 0,
      };
      if (
        existing[0] &&
        JSON.stringify({
          title: existing[0].title,
          description: existing[0].description,
          required: existing[0].required,
          first_timer_only: existing[0].first_timer_only,
          completion_mode: existing[0].completion_mode,
          template_version: existing[0].template_version,
          sort_order: existing[0].sort_order,
        }) !== JSON.stringify(snapshot)
      ) {
        unresolved += 1;
        orgCounts.unresolved += 1;
        await saveSnapshotMapping(
          tx,
          event.org_id,
          sourceKey,
          event.event_id,
          sourceFingerprint,
          "unresolved",
          "event_requirement_snapshot_drift",
        );
        continue;
      }
      let inserted: { id: string }[];
      try {
        inserted = await tx.savepoint(
          async (sp) => sp<{ id: string }[]>`
          INSERT INTO public.event_requirements (
            id, org_id, event_id, template_item_id, title, description, required, first_timer_only,
            completion_mode, template_version, sort_order
          ) VALUES (
            ${requirementId}, ${event.org_id}, ${event.event_id}, ${item.id}, ${snapshot.title}, ${snapshot.description},
            ${snapshot.required}, ${snapshot.first_timer_only}, ${snapshot.completion_mode},
            ${snapshot.template_version}, ${snapshot.sort_order}
          ) ON CONFLICT (id) DO NOTHING
          RETURNING id`,
        );
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code !== "23514") throw error;
        unresolved += 1;
        orgCounts.unresolved += 1;
        await saveSnapshotMapping(
          tx,
          event.org_id,
          sourceKey,
          event.event_id,
          sourceFingerprint,
          "unresolved",
          "event_requirement_constraint_invalid",
        );
        continue;
      }
      if (!existing[0] && inserted.length === 0) {
        unresolved += 1;
        orgCounts.unresolved += 1;
        await saveSnapshotMapping(
          tx,
          event.org_id,
          sourceKey,
          event.event_id,
          sourceFingerprint,
          "unresolved",
          "deterministic_requirement_id_conflict",
        );
        continue;
      }
      await saveSnapshotMapping(tx, event.org_id, sourceKey, event.event_id, sourceFingerprint, "mapped", null);
      mapped += 1;
      orgCounts.mapped += 1;
    }
  }
  return { mapped, unresolved };
}

function deterministicUuid(value: string): string {
  const namespace = Buffer.from(UUID_NAMESPACE.replaceAll("-", ""), "hex");
  const digest = createHash("sha1").update(namespace).update(value).digest();
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = digest.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function saveSnapshotMapping(
  tx: TransactionSql,
  orgId: string,
  sourceKey: string,
  eventId: string,
  sourceFingerprint: string,
  status: "mapped" | "unresolved",
  reason: string | null,
) {
  await tx`
    INSERT INTO public.event_migration_mappings (
      source_table, source_key, org_id, target_table, target_event_id,
      target_participation_event_id, target_participation_id, status, blocking_reason, source_fingerprint
    ) VALUES (
      'event_requirements', ${sourceKey}, ${orgId}, 'events', ${eventId}, NULL, NULL,
      ${status}, ${reason}, ${sourceFingerprint}
    ) ON CONFLICT (source_table, org_id, source_key) DO UPDATE SET
      target_table = EXCLUDED.target_table,
      target_event_id = EXCLUDED.target_event_id,
      status = EXCLUDED.status,
      blocking_reason = EXCLUDED.blocking_reason,
      source_fingerprint = EXCLUDED.source_fingerprint,
      updated_at = now()`;
}

async function migrateCompletions(tx: TransactionSql, tally: CountTally) {
  let after: { org_id: string; event_id: string; user_id: string; item_id: string; id: string } | null = null;
  while (true) {
    const pagePredicate: postgres.PendingQuery<postgres.Row[]> = after
      ? tx`AND (progress.org_id, progress.event_id, progress.user_id, progress.item_id, progress.id)
        > (${after.org_id}, ${after.event_id}, ${after.user_id}, ${after.item_id}, ${after.id})`
      : tx``;
    const rows = await tx<
      (Row & {
        item_id: string;
        user_id: string;
        snapshot_updated_at: string | null;
        snapshot_created_at: string | null;
        has_source_snapshot: boolean;
        // timestamptz: postgres.js parses these to Date.
        created_at: Date | null;
        updated_at: Date | null;
      })[]
    >`
      SELECT progress.*, to_jsonb(progress)::text AS source_json,
        progress_mapping.source_snapshot->>'updated_at' AS snapshot_updated_at,
        progress_mapping.source_snapshot->>'created_at' AS snapshot_created_at,
        progress_mapping.source_snapshot IS NOT NULL AS has_source_snapshot
      FROM public.member_checklist_progress progress
      JOIN public.event_migration_mappings progress_mapping
        ON progress_mapping.source_table = 'member_checklist_progress'
        AND progress_mapping.org_id = progress.org_id
        AND progress_mapping.source_key = progress.id::text
        AND progress_mapping.status = 'mapped'
      WHERE progress.event_id IS NOT NULL AND progress.completed IS TRUE ${pagePredicate}
      ORDER BY progress.org_id, progress.event_id, progress.user_id, progress.item_id, progress.id
      LIMIT 100`;
    if (rows.length === 0) break;
    const last = rows.at(-1);
    if (!last) break;
    after = {
      org_id: last.org_id,
      event_id: String(last.event_id),
      user_id: last.user_id,
      item_id: last.item_id,
      id: last.id,
    };
    for (const row of rows) {
      const counts = tally.sinkFor(row.org_id);
      const sourceRequirementKey = `${row.event_id}:${row.item_id}`;
      const requirementMappings = await tx<{ status: string }[]>`
      SELECT status FROM public.event_migration_mappings
      WHERE source_table = 'event_requirements' AND org_id = ${row.org_id} AND source_key = ${sourceRequirementKey}`;
      let requirement: { id: string; template_version: number }[] = [];
      if (requirementMappings[0]?.status === "mapped") {
        requirement = await tx<{ id: string; template_version: number }[]>`
        SELECT id, template_version FROM public.event_requirements
        WHERE org_id = ${row.org_id} AND event_id = ${row.event_id}
          AND template_item_id = ${row.item_id} AND template_version = 1`;
      }
      if (requirement.length !== 1) {
        await saveMapping(
          tx,
          { table: "member_checklist_progress" },
          row,
          String(row.event_id),
          "unresolved",
          "event_requirement_snapshot_missing",
        );
        addCount(counts, "member_checklist_completions", "unresolved");
        continue;
      }
      const snapshotCompletedAt = row.snapshot_updated_at ?? row.snapshot_created_at ?? null;
      const completedAt = row.has_source_snapshot ? snapshotCompletedAt : (row.updated_at ?? row.created_at ?? null);
      if (!completedAt) {
        await saveMapping(
          tx,
          { table: "member_checklist_progress" },
          row,
          String(row.event_id),
          "unresolved",
          "completion_timestamp_missing",
        );
        addCount(counts, "member_checklist_completions", "unresolved");
        continue;
      }
      const existing = await tx<{ id: string; requirement_version: number; timestamp_matches: boolean }[]>`
      SELECT id, requirement_version, completed_at = ${completedAt}::timestamptz AS timestamp_matches
      FROM public.event_requirement_completions
      WHERE org_id = ${row.org_id} AND event_id = ${row.event_id} AND requirement_id = ${requirement[0].id}
        AND profile_id = ${row.user_id}`;
      if (existing[0]) {
        if (
          existing[0].id === row.id &&
          existing[0].requirement_version === requirement[0].template_version &&
          existing[0].timestamp_matches
        ) {
          addCount(counts, "member_checklist_completions", "mapped");
        } else {
          await saveMapping(
            tx,
            { table: "member_checklist_progress" },
            row,
            String(row.event_id),
            "unresolved",
            "completion_target_conflict",
          );
          addCount(counts, "member_checklist_completions", "unresolved");
        }
        continue;
      }
      const inserted = await tx<{ id: string }[]>`
      INSERT INTO public.event_requirement_completions (
        id, org_id, event_id, requirement_id, profile_id, completed_by_profile_id, requirement_version, completed_at
      ) VALUES (
        ${row.id}, ${row.org_id}, ${row.event_id}, ${requirement[0].id}, ${row.user_id}, NULL,
        ${requirement[0].template_version}, ${completedAt}
      ) ON CONFLICT DO NOTHING RETURNING id`;
      if (inserted[0]?.id !== row.id) {
        await saveMapping(
          tx,
          { table: "member_checklist_progress" },
          row,
          String(row.event_id),
          "unresolved",
          "completion_target_conflict",
        );
        addCount(counts, "member_checklist_completions", "unresolved");
      } else {
        addCount(counts, "member_checklist_completions", "mapped");
      }
    }
  }
}

async function reconcileIncompleteCompletions(tx: TransactionSql, tally: CountTally) {
  let after: { org_id: string; event_id: string; user_id: string; item_id: string; id: string } | null = null;
  while (true) {
    const pagePredicate: postgres.PendingQuery<postgres.Row[]> = after
      ? tx`AND (progress.org_id, progress.event_id, progress.user_id, progress.item_id, progress.id)
        > (${after.org_id}, ${after.event_id}, ${after.user_id}, ${after.item_id}, ${after.id})`
      : tx``;
    const rows = await tx<(Row & { item_id: string; user_id: string })[]>`
      SELECT progress.*, to_jsonb(progress)::text AS source_json
      FROM public.member_checklist_progress progress
      JOIN public.event_migration_mappings progress_mapping
        ON progress_mapping.source_table = 'member_checklist_progress'
        AND progress_mapping.org_id = progress.org_id
        AND progress_mapping.source_key = progress.id::text
        AND progress_mapping.status = 'mapped'
      WHERE progress.event_id IS NOT NULL AND progress.completed IS NOT TRUE ${pagePredicate}
        AND EXISTS (
          SELECT 1
          FROM public.event_requirements requirement
          JOIN public.event_requirement_completions completion
            ON completion.org_id = requirement.org_id
            AND completion.event_id = requirement.event_id
            AND completion.requirement_id = requirement.id
            AND completion.profile_id = progress.user_id
          WHERE requirement.org_id = progress.org_id
            AND requirement.event_id = progress.event_id
            AND requirement.template_item_id = progress.item_id
        )
      ORDER BY progress.org_id, progress.event_id, progress.user_id, progress.item_id, progress.id
      LIMIT 100`;
    if (rows.length === 0) break;
    const last = rows.at(-1);
    if (!last) break;
    after = {
      org_id: last.org_id,
      event_id: String(last.event_id),
      user_id: last.user_id,
      item_id: last.item_id,
      id: last.id,
    };
    for (const row of rows) {
      const counts = tally.sinkFor(row.org_id);
      await saveMapping(
        tx,
        { table: "member_checklist_progress" },
        row,
        String(row.event_id),
        "unresolved",
        "completion_target_conflict",
      );
      retractMapped(counts, "member_checklist_progress");
      addCount(counts, "member_checklist_progress", "unresolved");
    }
  }
}

function withRequirements(byOrg: Record<string, OrgReport>, requirements: Map<string, RequirementCounts>) {
  const orgIds = [...new Set([...Object.keys(byOrg), ...requirements.keys()])].sort();
  return Object.fromEntries(
    orgIds.map((orgId) => [
      orgId,
      {
        ...(byOrg[orgId] ?? { mappings: {}, unresolvedMappings: 0 }),
        requirements: requirements.get(orgId) ?? { mapped: 0, unresolved: 0 },
      },
    ]),
  );
}

export async function backfillEventLogistics(database: Sql | TransactionSql, apply: boolean): Promise<Report> {
  const tally = createCountTally();
  let report: Report = {
    mappings: tally.total,
    requirements: { mapped: 0, unresolved: 0 },
    cutover: { ready: false, unresolvedMappings: 0 },
    byOrg: {},
  };
  try {
    await inEventBackfillTransaction(database, apply, async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext('canonical-event-logistics-backfill'))`;
      for (const source of SOURCES) await tx`LOCK TABLE ${tx(source.table)} IN SHARE UPDATE EXCLUSIVE MODE`;
      await tx`LOCK TABLE public.event_migration_mappings IN SHARE UPDATE EXCLUSIVE MODE`;
      await tx`LOCK TABLE public.event_requirements, public.event_requirement_completions IN SHARE UPDATE EXCLUSIVE MODE`;
      const campYearRows = await tx<
        { org_id: string; source_key: string; target_event_id: string | null; status: string }[]
      >`
        SELECT org_id, source_key, target_event_id, status
        FROM public.event_migration_mappings WHERE source_table = 'camp_years'`;
      const campYearEvents = new Map(campYearRows.map((row) => [`${row.org_id}:${Number(row.source_key)}`, row]));
      for (const source of ROOT_SOURCES) await mapSource(tx, source, tally, campYearEvents);
      const requirementsByOrg = new Map<string, RequirementCounts>();
      const requirementCounts = await snapshotRequirements(tx, requirementsByOrg);
      for (const source of CHILD_SOURCES) await mapSource(tx, source, tally, campYearEvents);
      await migrateCompletions(tx, tally);
      await reconcileIncompleteCompletions(tx, tally);
      const rows = await tx<{ count: number }[]>`
        SELECT count(*)::int AS count FROM public.event_migration_mappings WHERE status = 'unresolved'`;
      const unresolvedMappings = Number(rows[0]?.count ?? 0);
      report = {
        mappings: structuredClone(tally.total),
        requirements: requirementCounts,
        cutover: { ready: unresolvedMappings === 0, unresolvedMappings },
        byOrg: withRequirements(await orgReports(tx, tally), requirementsByOrg),
      };
      if (!apply) throw dryRunRollback;
    });
  } catch (error) {
    if (error !== dryRunRollback) throw error;
  }
  return report;
}

async function main() {
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Operator-run migration target is selected explicitly.
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("Set DATABASE_URL to the isolated rehearsal or approved deployment target.");
  const apply = process.argv.includes("--apply");
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Applying requires explicit operator opt-in.
  if (apply && process.env.ALLOW_CANONICAL_EVENT_BACKFILL !== "1") {
    throw new Error("Applying requires ALLOW_CANONICAL_EVENT_BACKFILL=1 after preflight and legacy writer quiescence.");
  }
  const database = postgres(databaseUrl, { max: 1, prepare: false, idle_timeout: 5 });
  try {
    const report = await backfillEventLogistics(database, apply);
    process.stdout.write(`${JSON.stringify({ mode: apply ? "apply" : "dry-run-rolled-back", report }, null, 2)}\n`);
    if (!report.cutover.ready) process.exitCode = 2;
  } finally {
    await database.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
