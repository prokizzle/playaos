import {
  annualRowToCampDetailsColumns,
  participationStatusFromDecision,
  participationStatusFromRsvp,
} from "@playa-os/portal-data/participation/field-map";
import { campYearEventId, sourceFingerprint } from "@playa-os/portal-data/settings/camp-year-event-id";
import postgres, { type Sql, type TransactionSql } from "postgres";

import { type BackfillLockOptions, parseLockAttempts, withBackfillLocks } from "./backfill-locks";
import {
  addCount,
  type CountSink,
  type CountTally,
  createCountTally,
  type MappingCounts,
  type OrgReport,
  orgReports,
} from "./backfill-report-by-org";
import { inEventBackfillTransaction } from "./event-backfill-transaction";
import { pathToFileURL } from "node:url";

const rollbackDryRun = new Error("CANONICAL_EVENT_BACKFILL_DRY_RUN");

/** A legacy column value postgres.js can bind back as a parameter. */
type LegacyScalar = null | string | number | boolean | Date | readonly LegacyScalar[];

interface LegacyRow {
  org_id: string;
  source_json: string;
  /**
   * A legacy column as postgres.js parsed it. The jsonb columns (itinerary, packing_list,
   * available_nights, nights_attending) arrive as parsed JSON objects, not scalars; they are only
   * ever passed to tx.json, which takes any JSON value, so they share this type.
   */
  [key: string]: LegacyScalar;
}

interface Mapping {
  source_table: string;
  source_key: string;
  org_id: string;
  target_table: "events" | "event_participations";
  target_event_id: string | null;
  target_participation_event_id: string | null;
  target_participation_id: string | null;
  status: "mapped" | "unresolved" | "excluded";
  blocking_reason: string | null;
  source_fingerprint: string;
}

interface BackfillReport {
  /** Totals across every org this run scanned; cutover blocks on any org's unresolved mapping. */
  mappings: MappingCounts;
  cutover: { ready: boolean; unresolvedMappings: number };
  /** The same counts per org (playa-0i3qp.11.80). */
  byOrg: Record<string, OrgReport & { skipped?: SkippedCounts }>;
  /** Rows this run left untouched, by reason. Present only when there are any. */
  skipped?: SkippedCounts;
}

/** Source rows a run did not write, per source table (playa-0i3qp.11.5.6). */
type SkippedCounts = Record<string, { lifecycleOwned: number }>;

interface LifecycleOwnership {
  /** Camp years whose mapping the lifecycle owns, as `org:year` keys. */
  years: Set<string>;
  /** Every event such a mapping targets. */
  targets: Set<string>;
}

/**
 * What the camp-year lifecycle owns. Once the lifecycle has written a year's mapping it owns that
 * year's event, provenance and mapping, and an event a lifecycle-owned mapping targets is never
 * written by any backfill, whichever legacy row it came from (ADR-132 amendment, playa-0i3qp.11.5.6).
 * Read after the run's org locks, which the lifecycle also takes first, so nothing changes owner
 * mid-run.
 */
async function lifecycleOwnership(tx: TransactionSql): Promise<LifecycleOwnership> {
  const rows = await tx<{ org_id: string; source_key: string; target_event_id: string | null }[]>`
    SELECT org_id, source_key, target_event_id FROM public.event_migration_mappings
    WHERE source_table = 'camp_years' AND owner = 'lifecycle'`;
  return {
    years: new Set(rows.map((row) => `${row.org_id}:${row.source_key}`)),
    targets: new Set(rows.flatMap((row) => (row.target_event_id ? [row.target_event_id] : []))),
  };
}

/** Split source rows into those this run writes and those it skips as lifecycle-owned. */
function partitionOwned(rows: LegacyRow[], isOwned: (row: LegacyRow) => boolean) {
  return { write: rows.filter((row) => !isOwned(row)), skip: rows.filter(isOwned) };
}

function skippedReport(skips: Record<string, LegacyRow[]>) {
  const total: SkippedCounts = {};
  const byOrg: Record<string, SkippedCounts> = {};
  for (const [source, rows] of Object.entries(skips)) {
    for (const row of rows) {
      const orgId = String(row.org_id);
      const org = byOrg[orgId] ?? {};
      byOrg[orgId] = { ...org, [source]: { lifecycleOwned: (org[source]?.lifecycleOwned ?? 0) + 1 } };
      total[source] = { lifecycleOwned: (total[source]?.lifecycleOwned ?? 0) + 1 };
    }
  }
  return { total: Object.keys(total).length > 0 ? total : null, byOrg };
}

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 70)
    .replace(/-+$/g, "");
}

function dateOnly(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "string") return value.slice(0, 10);
  return null;
}

async function sourceRows(
  tx: TransactionSql,
  table: "camp_years" | "member_camp_years" | "summer_camp_events" | "summer_camp_rsvps",
) {
  return tx<
    LegacyRow[]
  >`SELECT source.*, to_jsonb(source)::text AS source_json FROM ${tx(table)} AS source ORDER BY source.org_id, to_jsonb(source)::text`;
}

async function existingMapping(tx: TransactionSql, sourceTable: string, orgId: string, sourceKey: string) {
  const rows = await tx<Mapping[]>`
    SELECT source_table, source_key, org_id, target_table, target_event_id,
      target_participation_event_id, target_participation_id, status, blocking_reason, source_fingerprint
    FROM public.event_migration_mappings
    WHERE source_table = ${sourceTable} AND org_id = ${orgId} AND source_key = ${sourceKey}
    FOR UPDATE`;
  return rows[0];
}

async function saveMapping(tx: TransactionSql, input: Omit<Mapping, "source_fingerprint"> & { sourceJson: string }) {
  const fingerprint = sourceFingerprint(input.sourceJson);
  const previous = await existingMapping(tx, input.source_table, input.org_id, input.source_key);
  const deletedProfileExclusion = input.status === "excluded" && input.blocking_reason === "profile_account_deleted";
  const unresolvedSourceCorrection = previous?.status === "unresolved";
  if (
    previous &&
    previous.source_fingerprint !== fingerprint &&
    !deletedProfileExclusion &&
    !unresolvedSourceCorrection
  ) {
    throw new Error(`Legacy source changed after mapping: ${input.source_table}/${input.org_id}/${input.source_key}`);
  }

  await tx`
    INSERT INTO public.event_migration_mappings (
      source_table, source_key, org_id, target_table, target_event_id,
      target_participation_event_id, target_participation_id, status,
      blocking_reason, source_fingerprint
    ) VALUES (
      ${input.source_table}, ${input.source_key}, ${input.org_id}, ${input.target_table}, ${input.target_event_id},
      ${input.target_participation_event_id}, ${input.target_participation_id}, ${input.status},
      ${input.blocking_reason}, ${fingerprint}
    )
    ON CONFLICT (source_table, org_id, source_key) DO UPDATE SET
      target_table = EXCLUDED.target_table,
      target_event_id = EXCLUDED.target_event_id,
      target_participation_event_id = EXCLUDED.target_participation_event_id,
      target_participation_id = EXCLUDED.target_participation_id,
      status = EXCLUDED.status,
      blocking_reason = EXCLUDED.blocking_reason,
      source_fingerprint = EXCLUDED.source_fingerprint,
      updated_at = now()`;
}

async function isDeletedProfile(tx: TransactionSql, profileId: string) {
  const rows = await tx<{ deleted: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM public.account_deletions WHERE profile_ids @> ARRAY[${profileId}::uuid]
    ) AS deleted`;
  return rows[0]?.deleted === true;
}

async function resolveEventMapping(tx: TransactionSql, orgId: string, sourceTable: string, sourceKey: string) {
  const rows = await tx<{ target_event_id: string | null }[]>`
    SELECT target_event_id FROM public.event_migration_mappings
    WHERE source_table = ${sourceTable} AND org_id = ${orgId} AND source_key = ${sourceKey}`;
  return rows[0]?.target_event_id ?? null;
}

async function reconcileCampYearLifecycle(tx: TransactionSql, orgId: string, eventId: string, row: LegacyRow) {
  if (row.status === "finalized") {
    await tx`
      UPDATE public.events
      SET status = 'archived', archived_at = COALESCE(${row.finalized_at ?? null}::timestamptz, archived_at)
      WHERE org_id = ${orgId} AND id = ${eventId}`;
  } else if (row.status === "planning") {
    await tx`
      UPDATE public.events
      SET status = 'draft', published_at = NULL, archived_at = NULL
      WHERE org_id = ${orgId} AND id = ${eventId}`;
  }
}

async function linkCampYearRollovers(tx: TransactionSql, rows: LegacyRow[], tally: CountTally) {
  for (const row of rows) {
    if (row.rolled_from_year === null || row.rolled_from_year === undefined) continue;
    const orgId = String(row.org_id);
    const counts = tally.sinkFor(orgId);
    const year = Number(row.year);
    const eventId = await resolveEventMapping(tx, orgId, "camp_years", String(year));
    const previousEventId = await resolveEventMapping(tx, orgId, "camp_years", String(row.rolled_from_year));
    if (!eventId) continue;
    const current = await tx<
      {
        source_event_id: string | null;
        status: string;
        start_date: string | null;
        end_date: string | null;
        timezone: string | null;
      }[]
    >`
      SELECT source_event_id, status, start_date::text, end_date::text, timezone FROM public.events
      WHERE org_id = ${orgId} AND id = ${eventId} FOR UPDATE`;
    const previousMapping = await existingMapping(tx, "camp_years", orgId, String(year));
    if (previousMapping?.status === "unresolved") {
      await reconcileCampYearLifecycle(tx, orgId, eventId, row);
      const reconciled = await tx<
        {
          source_event_id: string | null;
          status: string;
          start_date: string | null;
          end_date: string | null;
          timezone: string | null;
        }[]
      >`
        SELECT source_event_id, status, start_date::text, end_date::text, timezone FROM public.events
        WHERE org_id = ${orgId} AND id = ${eventId} FOR UPDATE`;
      if (reconciled[0]) current[0] = reconciled[0];
    }
    let blocker: string | null = null;
    if (Number(row.rolled_from_year) === year) blocker = "rollover_source_year_matches_target_year";
    else if (!previousEventId) blocker = "rollover_source_event_mapping_missing";
    else if (current[0]?.source_event_id && current[0].source_event_id !== previousEventId) {
      blocker = "rollover_source_conflicts_with_existing_event_predecessor";
    } else {
      await tx`UPDATE public.events SET source_event_id = ${previousEventId} WHERE org_id = ${orgId} AND id = ${eventId}`;
    }
    if (
      !blocker &&
      row.status === "active" &&
      !(current[0]?.status === "published" && current[0]?.start_date && current[0]?.end_date && current[0]?.timezone)
    ) {
      blocker = "active_camp_year_requires_validated_event_dates_and_timezone";
    }
    const status = blocker ? "unresolved" : "mapped";
    await saveMapping(tx, {
      source_table: "camp_years",
      source_key: String(year),
      org_id: orgId,
      target_table: "events",
      target_event_id: eventId,
      target_participation_event_id: null,
      target_participation_id: null,
      status,
      blocking_reason: blocker,
      sourceJson: String(row.source_json),
    });
    addCount(counts, "camp_years", status);
  }
}

async function upsertCampYearEvent(tx: TransactionSql, row: LegacyRow, counts: CountSink) {
  const year = Number(row.year);
  const key = String(year);
  const orgId = String(row.org_id);
  const eventId = campYearEventId(orgId, year);
  const status = String(row.status);
  let mappingStatus: "mapped" | "unresolved" = status === "active" ? "unresolved" : "mapped";
  let blocker = status === "active" ? "active_camp_year_requires_validated_event_dates_and_timezone" : null;
  const orgRows = await tx<{ name: string }[]>`SELECT name FROM public.organizations WHERE id = ${orgId}`;
  if (!orgRows[0]) {
    await saveMapping(tx, {
      source_table: "camp_years",
      source_key: key,
      org_id: orgId,
      target_table: "events",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status: "unresolved",
      blocking_reason: "organization_not_found",
      sourceJson: String(row.source_json),
    });
    addCount(counts, "camp_years", "unresolved");
    return;
  }
  const existing = await tx<
    { id: string; status: string; start_date: string | null; end_date: string | null; timezone: string | null }[]
  >`
    SELECT id, status, start_date::text, end_date::text, timezone FROM public.events WHERE id = ${eventId}`;
  if (existing[0]) {
    const mapping = await existingMapping(tx, "camp_years", orgId, key);
    if (!mapping || mapping.target_event_id !== eventId) {
      await saveMapping(tx, {
        source_table: "camp_years",
        source_key: key,
        org_id: orgId,
        target_table: "events",
        target_event_id: null,
        target_participation_event_id: null,
        target_participation_id: null,
        status: "unresolved",
        blocking_reason: "deterministic_event_id_collision",
        sourceJson: String(row.source_json),
      });
      addCount(counts, "camp_years", "unresolved");
      return;
    }
    if (mapping.status === "unresolved") {
      await reconcileCampYearLifecycle(tx, orgId, eventId, row);
      const reconciled = await tx<
        { id: string; status: string; start_date: string | null; end_date: string | null; timezone: string | null }[]
      >`
        SELECT id, status, start_date::text, end_date::text, timezone
        FROM public.events WHERE org_id = ${orgId} AND id = ${eventId} FOR UPDATE`;
      if (reconciled[0]) existing[0] = reconciled[0];
    }
    if (
      status === "active" &&
      existing[0].status === "published" &&
      existing[0].start_date &&
      existing[0].end_date &&
      existing[0].timezone
    ) {
      mappingStatus = "mapped";
      blocker = null;
    }
  } else {
    const slugCollision = await tx<
      { id: string }[]
    >`SELECT id FROM public.events WHERE org_id = ${orgId} AND slug = ${`camp-year-${year}`}`;
    if (slugCollision[0]) {
      await saveMapping(tx, {
        source_table: "camp_years",
        source_key: key,
        org_id: orgId,
        target_table: "events",
        target_event_id: null,
        target_participation_event_id: null,
        target_participation_id: null,
        status: "unresolved",
        blocking_reason: "canonical_event_slug_collision",
        sourceJson: String(row.source_json),
      });
      addCount(counts, "camp_years", "unresolved");
      return;
    }
    const eventName = `${orgRows[0].name} ${year}`.slice(0, 190);
    await tx`
      INSERT INTO public.events (id, org_id, slug, name, status)
      VALUES (${eventId}, ${orgId}, ${`camp-year-${year}`}, ${eventName}, ${status === "finalized" ? "archived" : "draft"})`;
  }
  await tx`
    INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status, started_at, finalized_at, rolled_from_year, lessons_learned, source_created_at)
    VALUES (${orgId}, ${eventId}, ${year}, ${status}, ${row.started_at ?? null}, ${row.finalized_at ?? null}, ${row.rolled_from_year ?? null}, ${row.lessons_learned ?? null}, ${row.created_at ?? null})
    ON CONFLICT (org_id, event_id) DO UPDATE SET
      source_year = EXCLUDED.source_year, source_status = EXCLUDED.source_status,
      started_at = EXCLUDED.started_at, finalized_at = EXCLUDED.finalized_at,
      rolled_from_year = EXCLUDED.rolled_from_year, lessons_learned = EXCLUDED.lessons_learned,
      source_created_at = EXCLUDED.source_created_at`;
  await saveMapping(tx, {
    source_table: "camp_years",
    source_key: key,
    org_id: orgId,
    target_table: "events",
    target_event_id: eventId,
    target_participation_event_id: null,
    target_participation_id: null,
    status: mappingStatus,
    blocking_reason: blocker,
    sourceJson: String(row.source_json),
  });
  if (row.rolled_from_year === null || row.rolled_from_year === undefined)
    addCount(counts, "camp_years", mappingStatus);
}

async function upsertSummerEvent(tx: TransactionSql, row: LegacyRow, counts: CountSink) {
  const id = String(row.id);
  const orgId = String(row.org_id);
  let status: "mapped" | "unresolved" = "unresolved";
  let blockingReason: string | null = "legacy_active_flag_does_not_prove_canonical_lifecycle_or_registration_window";
  const existing = await tx<
    {
      id: string;
      org_id: string;
      status: string;
      start_date: string | null;
      end_date: string | null;
      timezone: string | null;
    }[]
  >`SELECT id, org_id, status, start_date::text, end_date::text, timezone FROM public.events WHERE id = ${id}`;
  if (existing[0] && existing[0].org_id !== orgId) {
    await saveMapping(tx, {
      source_table: "summer_camp_events",
      source_key: id,
      org_id: orgId,
      target_table: "events",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status,
      blocking_reason: "source_event_uuid_collides_with_another_org",
      sourceJson: String(row.source_json),
    });
    addCount(counts, "summer_camp_events", "unresolved");
    return;
  }
  const previousMapping = await existingMapping(tx, "summer_camp_events", orgId, id);
  if (existing[0] && previousMapping?.target_event_id !== id) {
    await saveMapping(tx, {
      source_table: "summer_camp_events",
      source_key: id,
      org_id: orgId,
      target_table: "events",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status,
      blocking_reason: "source_event_uuid_collides_with_existing_canonical_event",
      sourceJson: String(row.source_json),
    });
    addCount(counts, "summer_camp_events", "unresolved");
    return;
  }
  const name = String(row.name);
  if (!name.trim() || name.length > 200) {
    await saveMapping(tx, {
      source_table: "summer_camp_events",
      source_key: id,
      org_id: orgId,
      target_table: "events",
      target_event_id: previousMapping?.status === "unresolved" && existing[0] ? id : null,
      target_participation_event_id: null,
      target_participation_id: null,
      status: "unresolved",
      blocking_reason: "source_event_name_invalid_for_canonical_event",
      sourceJson: String(row.source_json),
    });
    addCount(counts, "summer_camp_events", "unresolved");
    return;
  }
  if (
    existing[0] &&
    previousMapping?.status === "mapped" &&
    (existing[0].status === "archived" ||
      (existing[0].status === "published" && existing[0].start_date && existing[0].end_date && existing[0].timezone))
  ) {
    status = "mapped";
    blockingReason = null;
  }
  const slugBase = slugify(name).slice(0, 58).replace(/-+$/, "") || "work-weekend";
  const slug = `${slugBase}-${id.slice(0, 8)}`;
  if (!existing[0]) {
    const slugCollision = await tx<{ id: string }[]>`
      SELECT id FROM public.events WHERE org_id = ${orgId} AND slug = ${slug}`;
    if (slugCollision[0]) {
      await saveMapping(tx, {
        source_table: "summer_camp_events",
        source_key: id,
        org_id: orgId,
        target_table: "events",
        target_event_id: null,
        target_participation_event_id: null,
        target_participation_id: null,
        status: "unresolved",
        blocking_reason: "canonical_event_slug_collision",
        sourceJson: String(row.source_json),
      });
      addCount(counts, "summer_camp_events", "unresolved");
      return;
    }
    await tx`
      INSERT INTO public.events (id, org_id, slug, name, description, location, status, start_date, end_date, capacity)
      VALUES (${id}, ${orgId}, ${slug}, ${name}, ${row.description ?? null}, ${row.location ?? null}, 'draft', ${row.start_date}, ${row.end_date}, ${row.max_attendees ?? null})`;
  } else if (previousMapping?.status === "unresolved") {
    const slugCollision = await tx<{ id: string }[]>`
      SELECT id FROM public.events
      WHERE org_id = ${orgId} AND slug = ${slug} AND id <> ${id}`;
    if (slugCollision[0]) {
      await saveMapping(tx, {
        source_table: "summer_camp_events",
        source_key: id,
        org_id: orgId,
        target_table: "events",
        target_event_id: id,
        target_participation_event_id: null,
        target_participation_id: null,
        status: "unresolved",
        blocking_reason: "canonical_event_slug_collision",
        sourceJson: String(row.source_json),
      });
      addCount(counts, "summer_camp_events", "unresolved");
      return;
    }
    await tx`
      UPDATE public.events
      SET slug = ${slug}, name = ${name}, description = ${row.description ?? null}, location = ${row.location ?? null},
          start_date = ${row.start_date}, end_date = ${row.end_date}, capacity = ${row.max_attendees ?? null}
      WHERE org_id = ${orgId} AND id = ${id}`;
  }
  await tx`
    INSERT INTO public.work_weekend_event_details (
      org_id, event_id, source_year, source_created_at, source_updated_at, source_is_active, hero_image_url, tagline, details_markdown,
      itinerary, packing_list, directions_url, directions_notes, group_chat_url,
      registration_deadline, available_nights, cost_per_night, airbnb_cost_per_person, food_cost_per_person
    ) VALUES (
      ${orgId}, ${id}, ${row.year}, ${row.created_at ?? null}, ${row.updated_at ?? null}, ${row.is_active}, ${row.hero_image_url ?? null}, ${row.tagline ?? null}, ${row.details_markdown ?? null},
      ${tx.json(row.itinerary)}, ${tx.json(row.packing_list)}, ${row.directions_url ?? null}, ${row.directions_notes ?? null}, ${row.group_chat_url ?? null},
      ${row.registration_deadline ?? null}, ${tx.json(row.available_nights)}, ${row.cost_per_night ?? null}, ${row.airbnb_cost_per_person ?? null}, ${row.food_cost_per_person ?? null}
    ) ON CONFLICT (org_id, event_id) DO UPDATE SET
      source_year = EXCLUDED.source_year, source_created_at = EXCLUDED.source_created_at,
      source_updated_at = EXCLUDED.source_updated_at, source_is_active = EXCLUDED.source_is_active, hero_image_url = EXCLUDED.hero_image_url,
      tagline = EXCLUDED.tagline, details_markdown = EXCLUDED.details_markdown,
      itinerary = EXCLUDED.itinerary, packing_list = EXCLUDED.packing_list,
      directions_url = EXCLUDED.directions_url, directions_notes = EXCLUDED.directions_notes,
      group_chat_url = EXCLUDED.group_chat_url, registration_deadline = EXCLUDED.registration_deadline,
      available_nights = EXCLUDED.available_nights, cost_per_night = EXCLUDED.cost_per_night,
      airbnb_cost_per_person = EXCLUDED.airbnb_cost_per_person, food_cost_per_person = EXCLUDED.food_cost_per_person`;
  await saveMapping(tx, {
    source_table: "summer_camp_events",
    source_key: id,
    org_id: orgId,
    target_table: "events",
    target_event_id: id,
    target_participation_event_id: null,
    target_participation_id: null,
    status,
    blocking_reason: blockingReason,
    sourceJson: String(row.source_json),
  });
  addCount(counts, "summer_camp_events", status);
}

async function upsertCampYearParticipation(tx: TransactionSql, row: LegacyRow, counts: CountSink) {
  const orgId = String(row.org_id);
  const id = String(row.id);
  if (await isDeletedProfile(tx, String(row.user_id))) {
    await saveMapping(tx, {
      source_table: "member_camp_years",
      source_key: id,
      org_id: orgId,
      target_table: "event_participations",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status: "excluded",
      blocking_reason: "profile_account_deleted",
      sourceJson: String(row.source_json),
    });
    addCount(counts, "member_camp_years", "excluded");
    return;
  }
  const year = Number(row.year);
  const eventId = await resolveEventMapping(tx, orgId, "camp_years", String(year));
  const appRows = await tx<{ decision: string | null }[]>`
    SELECT decision FROM public.applications
    WHERE org_id = ${orgId} AND user_id = ${String(row.user_id)} AND year = ${year}
      AND (event_id IS NULL OR event_id = ${eventId})
    ORDER BY decision_made_at DESC NULLS LAST, created_at DESC LIMIT 1`;
  const decision = appRows[0]?.decision;
  const mappingSourceJson = JSON.stringify({ memberCampYear: row.source_json, applicationDecision: decision ?? null });
  const profiles = await tx<
    { id: string }[]
  >`SELECT id FROM public.profiles WHERE id = ${String(row.user_id)} AND org_id = ${orgId}`;
  let reason: string | null = null;
  if (!eventId) reason = "camp_year_event_mapping_missing";
  else if (!profiles[0]) reason = "profile_missing_or_belongs_to_another_org";
  if (reason || !eventId) {
    await saveMapping(tx, {
      source_table: "member_camp_years",
      source_key: id,
      org_id: orgId,
      target_table: "event_participations",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status: "unresolved",
      blocking_reason: reason ?? "camp_year_event_mapping_missing",
      sourceJson: mappingSourceJson,
    });
    addCount(counts, "member_camp_years", "unresolved");
    return;
  }
  const arrivalDate = dateOnly(row.arrival_date);
  const departureDate = dateOnly(row.departure_date);
  if (arrivalDate && departureDate && arrivalDate > departureDate) {
    await saveMapping(tx, {
      source_table: "member_camp_years",
      source_key: id,
      org_id: orgId,
      target_table: "event_participations",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status: "unresolved",
      blocking_reason: "arrival_departure_dates_inverted",
      sourceJson: mappingSourceJson,
    });
    addCount(counts, "member_camp_years", "unresolved");
    return;
  }
  if (
    row.container_item_count !== null &&
    row.container_item_count !== undefined &&
    Number(row.container_item_count) < 0
  ) {
    await saveMapping(tx, {
      source_table: "member_camp_years",
      source_key: id,
      org_id: orgId,
      target_table: "event_participations",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status: "unresolved",
      blocking_reason: "container_item_count_is_negative",
      sourceJson: mappingSourceJson,
    });
    addCount(counts, "member_camp_years", "unresolved");
    return;
  }
  const status = participationStatusFromDecision(decision);
  const participantConflict = await tx<{ id: string }[]>`
    SELECT id FROM public.event_participations
    WHERE org_id = ${orgId} AND event_id = ${eventId} AND profile_id = ${String(row.user_id)} AND id <> ${id}`;
  if (participantConflict[0]) {
    await saveMapping(tx, {
      source_table: "member_camp_years",
      source_key: id,
      org_id: orgId,
      target_table: "event_participations",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status: "unresolved",
      blocking_reason: "org_event_profile_participation_conflict",
      sourceJson: mappingSourceJson,
    });
    addCount(counts, "member_camp_years", "unresolved");
    return;
  }
  await tx`
    INSERT INTO public.event_participations (id, org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date, created_at, updated_at)
    VALUES (${id}, ${orgId}, ${eventId}, ${String(row.user_id)}, ${status}, ${row.attendance_response ?? null}, ${arrivalDate}, ${departureDate}, ${row.created_at ?? new Date().toISOString()}, ${row.updated_at ?? new Date().toISOString()})
    ON CONFLICT (id) DO NOTHING`;
  const inserted = await tx<
    { id: string }[]
  >`SELECT id FROM public.event_participations WHERE id = ${id} AND org_id = ${orgId} AND event_id = ${eventId} AND profile_id = ${String(row.user_id)}`;
  if (!inserted[0]) {
    await saveMapping(tx, {
      source_table: "member_camp_years",
      source_key: id,
      org_id: orgId,
      target_table: "event_participations",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status: "unresolved",
      blocking_reason: "participation_id_or_org_event_profile_conflict",
      sourceJson: mappingSourceJson,
    });
    addCount(counts, "member_camp_years", "unresolved");
    return;
  }
  // Every camp detail column comes from the shared field map, as in the participation writer.
  const details = annualRowToCampDetailsColumns(row);
  await tx`
    INSERT INTO public.camp_participation_details ${tx({ org_id: orgId, event_id: eventId, participation_id: id, ...details })}
    ON CONFLICT (org_id, event_id, participation_id) DO UPDATE SET ${tx(details)}`;
  await saveMapping(tx, {
    source_table: "member_camp_years",
    source_key: id,
    org_id: orgId,
    target_table: "event_participations",
    target_event_id: null,
    target_participation_event_id: eventId,
    target_participation_id: id,
    status: "mapped",
    blocking_reason: null,
    sourceJson: mappingSourceJson,
  });
  addCount(counts, "member_camp_years", "mapped");
}

async function upsertSummerRsvp(tx: TransactionSql, row: LegacyRow, counts: CountSink) {
  const orgId = String(row.org_id);
  const id = String(row.id);
  if (await isDeletedProfile(tx, String(row.user_id))) {
    await saveMapping(tx, {
      source_table: "summer_camp_rsvps",
      source_key: id,
      org_id: orgId,
      target_table: "event_participations",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status: "excluded",
      blocking_reason: "profile_account_deleted",
      sourceJson: String(row.source_json),
    });
    addCount(counts, "summer_camp_rsvps", "excluded");
    return;
  }
  const sourceEventId = String(row.event_id);
  const sourceEventMapping = await existingMapping(tx, "summer_camp_events", orgId, sourceEventId);
  const eventRows =
    sourceEventMapping?.target_event_id === sourceEventId
      ? await tx<{ id: string }[]>`SELECT id FROM public.events WHERE id = ${sourceEventId} AND org_id = ${orgId}`
      : [];
  const profiles = await tx<
    { id: string }[]
  >`SELECT id FROM public.profiles WHERE id = ${String(row.user_id)} AND org_id = ${orgId}`;
  const reason = !eventRows[0]
    ? "work_weekend_event_not_mapped"
    : !profiles[0]
      ? "profile_missing_or_belongs_to_another_org"
      : null;
  if (reason) {
    await saveMapping(tx, {
      source_table: "summer_camp_rsvps",
      source_key: id,
      org_id: orgId,
      target_table: "event_participations",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status: "unresolved",
      blocking_reason: reason,
      sourceJson: String(row.source_json),
    });
    addCount(counts, "summer_camp_rsvps", "unresolved");
    return;
  }
  const participantConflict = await tx<{ id: string }[]>`
    SELECT id FROM public.event_participations
    WHERE org_id = ${orgId} AND event_id = ${sourceEventId} AND profile_id = ${String(row.user_id)} AND id <> ${id}`;
  if (participantConflict[0]) {
    await saveMapping(tx, {
      source_table: "summer_camp_rsvps",
      source_key: id,
      org_id: orgId,
      target_table: "event_participations",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status: "unresolved",
      blocking_reason: "org_event_profile_participation_conflict",
      sourceJson: String(row.source_json),
    });
    addCount(counts, "summer_camp_rsvps", "unresolved");
    return;
  }
  await tx`
    INSERT INTO public.event_participations (id, org_id, event_id, profile_id, status, dietary_restrictions, created_at, updated_at)
    VALUES (${id}, ${orgId}, ${sourceEventId}, ${String(row.user_id)}, ${participationStatusFromRsvp(row.status == null ? null : String(row.status))}, ${row.dietary_restrictions ? [String(row.dietary_restrictions)] : null}, ${row.created_at ?? new Date().toISOString()}, ${row.updated_at ?? new Date().toISOString()})
    ON CONFLICT (id) DO NOTHING`;
  const participation = await tx<
    { id: string }[]
  >`SELECT id FROM public.event_participations WHERE id = ${id} AND org_id = ${orgId} AND event_id = ${sourceEventId} AND profile_id = ${String(row.user_id)}`;
  if (!participation[0]) {
    await saveMapping(tx, {
      source_table: "summer_camp_rsvps",
      source_key: id,
      org_id: orgId,
      target_table: "event_participations",
      target_event_id: null,
      target_participation_event_id: null,
      target_participation_id: null,
      status: "unresolved",
      blocking_reason: "participation_id_or_org_event_profile_conflict",
      sourceJson: String(row.source_json),
    });
    addCount(counts, "summer_camp_rsvps", "unresolved");
    return;
  }
  await tx`
    INSERT INTO public.work_weekend_participation_details (org_id, event_id, participation_id, nights_attending, is_day_trip_only, owes_food, amount_paid, notes)
    VALUES (${orgId}, ${sourceEventId}, ${id}, ${tx.json(row.nights_attending)}, ${row.is_day_trip_only}, ${row.owes_food}, ${row.amount_paid}, ${row.notes ?? null})
    ON CONFLICT (org_id, event_id, participation_id) DO UPDATE SET
      nights_attending = EXCLUDED.nights_attending, is_day_trip_only = EXCLUDED.is_day_trip_only,
      owes_food = EXCLUDED.owes_food, amount_paid = EXCLUDED.amount_paid, notes = EXCLUDED.notes`;
  await saveMapping(tx, {
    source_table: "summer_camp_rsvps",
    source_key: id,
    org_id: orgId,
    target_table: "event_participations",
    target_event_id: null,
    target_participation_event_id: sourceEventId,
    target_participation_id: id,
    status: "mapped",
    blocking_reason: null,
    sourceJson: String(row.source_json),
  });
  addCount(counts, "summer_camp_rsvps", "mapped");
}

export async function backfillCanonicalEvents(
  database: Sql | TransactionSql,
  apply = false,
  lockOptions: BackfillLockOptions = {},
) {
  let report: BackfillReport = { mappings: {}, cutover: { ready: false, unresolvedMappings: 0 }, byOrg: {} };
  try {
    await inEventBackfillTransaction(database, apply, async (tx) => {
      // Every org FOR NO KEY UPDATE, in id order, before the table locks. An annual bike reservation
      // takes its org FOR SHARE before it reads legacy_camp_year_details. FOR SHARE conflicts with
      // NO KEY UPDATE, so a reservation that starts now waits and then sees the years this run moves
      // to events (playa-0i3qp.11.39). Not FOR UPDATE: that also blocks the FOR KEY SHARE a profile
      // insert's org_id foreign-key check takes while it holds ROW EXCLUSIVE on profiles, and this
      // run's SHARE lock on profiles below would then deadlock with it.
      // Then SHARE on the legacy tables. A member write holding one of them that writes another closes
      // a cycle with these locks, so they are taken NOWAIT and retried, rather than
      // left to the deadlock detector (playa-0i3qp.11.44). The run itself is part of each attempt,
      // under a short lock_timeout, because a writer holding a row this run waits on closes the same
      // cycle after acquisition (playa-0i3qp.11.5.15).
      const { result } = await withBackfillLocks(tx, (sp) => backfillOnce(sp), lockOptions);
      report = result;
      if (!apply) throw rollbackDryRun;
    });
  } catch (error) {
    if (error !== rollbackDryRun) throw error;
  }
  return report;
}

/** One attempt's run, holding the backfill's locks. It starts from a fresh tally on every attempt. */
async function backfillOnce(tx: TransactionSql): Promise<BackfillReport> {
  const tally = createCountTally();
  const owned = await lifecycleOwnership(tx);
  const campYears = partitionOwned(await sourceRows(tx, "camp_years"), (row) => {
    const orgId = String(row.org_id);
    return (
      owned.years.has(`${orgId}:${String(row.year)}`) || owned.targets.has(campYearEventId(orgId, Number(row.year)))
    );
  });
  const summer = partitionOwned(await sourceRows(tx, "summer_camp_events"), (row) => owned.targets.has(String(row.id)));
  const years = campYears.write;
  const summerEvents = summer.write;
  const members = await sourceRows(tx, "member_camp_years");
  const rsvps = await sourceRows(tx, "summer_camp_rsvps");
  const sink = (row: LegacyRow) => tally.sinkFor(String(row.org_id));
  for (const row of years) await upsertCampYearEvent(tx, row, sink(row));
  await linkCampYearRollovers(tx, years, tally);
  for (const row of summerEvents) await upsertSummerEvent(tx, row, sink(row));
  for (const row of members) await upsertCampYearParticipation(tx, row, sink(row));
  for (const row of rsvps) await upsertSummerRsvp(tx, row, sink(row));
  const unresolved = await tx<
    { count: number }[]
  >`SELECT count(*)::int AS count FROM public.event_migration_mappings WHERE status = 'unresolved'`;
  const unresolvedMappings = Number(unresolved[0]?.count ?? 0);
  const skipped = skippedReport({ camp_years: campYears.skip, summer_camp_events: summer.skip });
  const byOrg: BackfillReport["byOrg"] = await orgReports(tx, tally);
  for (const [orgId, counts] of Object.entries(skipped.byOrg)) {
    byOrg[orgId] = { ...(byOrg[orgId] ?? { mappings: {}, unresolvedMappings: 0 }), skipped: counts };
  }
  return {
    mappings: structuredClone(tally.total),
    cutover: { ready: unresolvedMappings === 0, unresolvedMappings },
    byOrg,
    ...(skipped.total ? { skipped: skipped.total } : {}),
  };
}

async function main() {
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Operator-run migration target is selected explicitly.
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl)
    throw new Error(
      "Set DATABASE_URL to the isolated database to rehearse, or the approved deployment target to apply.",
    );
  const apply = process.argv.includes("--apply");
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Applying requires explicit operator opt-in.
  if (apply && process.env.ALLOW_CANONICAL_EVENT_BACKFILL !== "1") {
    throw new Error("Applying requires ALLOW_CANONICAL_EVENT_BACKFILL=1 after source preflight and quiescence.");
  }
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Operator override for a busy target database.
  const maxAttempts = parseLockAttempts(process.env.CANONICAL_EVENT_BACKFILL_LOCK_ATTEMPTS);
  const database = postgres(databaseUrl, { max: 1, prepare: false, idle_timeout: 5 });
  try {
    const report = await backfillCanonicalEvents(database, apply, { maxAttempts });
    process.stdout.write(`${JSON.stringify({ mode: apply ? "apply" : "dry-run-rolled-back", report }, null, 2)}\n`);
    if (!report.cutover.ready || Object.values(report.mappings).some((item) => item.unresolved > 0))
      process.exitCode = 2;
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
