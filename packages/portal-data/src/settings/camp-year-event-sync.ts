import type { Tx } from "@playa-os/db";
import { sql } from "drizzle-orm";

import { eventIdsInLockOrder } from "../org/event-lock-order";
import { campYearEventId, campYearEventSlug, sourceFingerprint } from "./camp-year-event-id";

type Executor = Pick<Tx, "execute">;

/**
 * How a camp year found its main event (ADR-132 amendment, playa-0i3qp.11.5.6):
 * - `minted`: the year had no event, so the lifecycle created one with the backfill's id.
 * - `adopted`: the year's mapped event, or its only event.
 * - `ambiguous`: several events claim the year, so none is chosen.
 * - `blocked`: a single candidate that cannot be used (archived, mapped to another year, or an id or
 *   slug collision); `blocker` names it.
 */
export type YearEventLink = "minted" | "adopted" | "ambiguous" | "blocked";

/** An active year's event is public only when it already has real dates and a timezone. */
export type YearEventPublication = "published" | "needs_dates";

export interface YearEventSync {
  eventId: string | null;
  link: YearEventLink;
  /** Set for an active year only. */
  publication: YearEventPublication | null;
  /** The mapping's blocking reason when it stays unresolved, else null. */
  blocker: string | null;
}

/** The backfill's blocker for an active year whose event is not yet published with dates. */
export const ACTIVE_YEAR_NEEDS_DATES = "active_camp_year_requires_validated_event_dates_and_timezone";
export const YEAR_EVENT_AMBIGUOUS = "camp_year_event_ambiguous";
export const YEAR_EVENT_ARCHIVED = "camp_year_event_archived";
/** The year's only event has legacy provenance for another camp year. */
export const YEAR_EVENT_OTHER_YEAR = "camp_year_event_mapped_to_other_year";
/** A backfill-owned mapping whose camp_years row changed after the lifecycle mapped it. */
export const SOURCE_CHANGED_AFTER_MAPPING = "camp_year_source_changed_after_lifecycle_mapping";

export interface YearEventTarget {
  link: YearEventLink;
  eventId: string | null;
  blocker: string | null;
}

type EventRow = {
  id: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  timezone: string | null;
  source_event_id: string | null;
};

type CampYearRow = {
  status: string;
  started_at: string | null;
  finalized_at: string | null;
  rolled_from_year: number | null;
  lessons_learned: string | null;
  created_at: string | null;
  source_json: string;
};

/** The event a camp year's migration mapping already points at, if any. */
export async function mappedYearEventId(tx: Executor, orgId: string, year: number): Promise<string | null> {
  const [row] = await tx.execute<{ target_event_id: string }>(sql`
    SELECT target_event_id FROM public.event_migration_mappings
     WHERE source_table = 'camp_years' AND org_id = ${orgId} AND source_key = ${String(year)}
       AND target_event_id IS NOT NULL`);
  return row?.target_event_id ?? null;
}

/**
 * Lock, FOR UPDATE and in uuid order (`eventIdsInLockOrder`), every existing event a lifecycle
 * transition may touch: for each of `years`, its mapped event, or else every event in the year
 * (`eventInYear`'s rule, as `linkYearEvent` counts them); for each of `predecessorYears`, its mapped
 * event, which a rollover link points the year's event at (playa-0i3qp.11.5.6).
 *
 * Call it before any other event lock in the transition. A rollover link updates the target's
 * `source_event_id`, whose foreign-key check takes KEY SHARE on the predecessor; locking the target
 * first would wait on the predecessor while holding the target, and a concurrent `updateOrgEvent`
 * that locks the pair in id order with the predecessor first would close a cycle.
 *
 * The set is stable for the rest of the transaction: the caller holds the org year-ownership lock
 * (`lockOrgYearOwnership`), and every writer that adds an event to a year, re-dates one, or changes
 * a camp-year mapping takes it first. A minted event is new, so no one else can hold it.
 */
export async function lockYearEventSet(
  tx: Executor,
  orgId: string,
  years: readonly number[],
  predecessorYears: readonly number[],
): Promise<void> {
  const ids = new Set<string>();
  for (const year of predecessorYears) {
    const mapped = await mappedYearEventId(tx, orgId, year);
    if (mapped) ids.add(mapped);
  }
  for (const year of years) {
    const mapped = await mappedYearEventId(tx, orgId, year);
    if (mapped) {
      ids.add(mapped);
      continue;
    }
    const inYear = await tx.execute<{ id: string }>(sql`
      SELECT e.id FROM public.events e
        LEFT JOIN public.legacy_camp_year_details l ON l.org_id = e.org_id AND l.event_id = e.id
       WHERE e.org_id = ${orgId}
         AND (e.start_date BETWEEN make_date(${year}, 1, 1) AND make_date(${year}, 12, 31) OR l.source_year = ${year})`);
    for (const row of inYear) ids.add(row.id);
  }
  for (const id of eventIdsInLockOrder(ids)) {
    await tx.execute(sql`SELECT id FROM public.events WHERE org_id = ${orgId} AND id = ${id} FOR UPDATE`);
  }
}

type YearEventCandidate = { id: string; status: string; source_year: number | null };

/** What {@link linkYearEvent} would do for a year: adopt an event, mint one, or stop on a blocker. */
export type YearEventPlan =
  | { link: "adopted"; eventId: string; blocker: null }
  | { link: "mint"; eventId: null; blocker: null }
  | { link: "ambiguous" | "blocked"; eventId: null; blocker: string };

function yearEventCandidates(year: number, orgId: string, forUpdate: boolean) {
  return sql`
    SELECT e.id, e.status, l.source_year
      FROM public.events e
      LEFT JOIN public.legacy_camp_year_details l ON l.org_id = e.org_id AND l.event_id = e.id
     WHERE e.org_id = ${orgId}
       AND (e.start_date BETWEEN make_date(${year}, 1, 1) AND make_date(${year}, 12, 31) OR l.source_year = ${year})
     ORDER BY e.id
     LIMIT 2${forUpdate ? sql` FOR UPDATE OF e` : sql``}`;
}

/**
 * The lifecycle's choice of a year's main event, shared by {@link linkYearEvent} and
 * {@link planYearEvent}. An existing mapping wins; else exactly one event in the year (every
 * status) is adopted unless it is archived or its provenance names another year; else none mints
 * and several are ambiguous.
 */
function chooseYearEvent(mapped: string | null, candidates: YearEventCandidate[], year: number): YearEventPlan {
  if (mapped) return { link: "adopted", eventId: mapped, blocker: null };
  if (candidates.length > 1) return { link: "ambiguous", eventId: null, blocker: YEAR_EVENT_AMBIGUOUS };
  const [only] = candidates;
  if (!only) return { link: "mint", eventId: null, blocker: null };
  if (only.status === "archived") return { link: "blocked", eventId: null, blocker: YEAR_EVENT_ARCHIVED };
  if (only.source_year !== null && Number(only.source_year) !== year) {
    return { link: "blocked", eventId: null, blocker: YEAR_EVENT_OTHER_YEAR };
  }
  return { link: "adopted", eventId: only.id, blocker: null };
}

/**
 * Read-only {@link linkYearEvent}: the event a lifecycle transition for `year` would target, with no
 * lock and no mint. Pages that check a year's readiness use it, so they check the event activation
 * will link rather than the event the navigation has selected (playa-0i3qp.11.2.65).
 */
export async function planYearEvent(db: Executor, orgId: string, year: number): Promise<YearEventPlan> {
  const mapped = await mappedYearEventId(db, orgId, year);
  if (mapped) return chooseYearEvent(mapped, [], year);
  const candidates = await db.execute<YearEventCandidate>(yearEventCandidates(year, orgId, false));
  return chooseYearEvent(null, [...candidates], year);
}

/**
 * Choose the camp year's main event, minting one when the year has none. Callers hold the org's
 * year-ownership lock (`lockOrgYearOwnership`), so no other writer can add an event to the year
 * meanwhile. The chosen event is locked FOR UPDATE until commit.
 *
 * The choice is {@link chooseYearEvent}'s (`eventInYear`'s rule, every status, as linkYearDates
 * counts it). Never mint beside another event.
 */
export async function linkYearEvent(tx: Executor, orgId: string, year: number): Promise<YearEventTarget> {
  const mapped = await mappedYearEventId(tx, orgId, year);
  if (mapped) {
    await tx.execute(sql`SELECT id FROM public.events WHERE org_id = ${orgId} AND id = ${mapped} FOR UPDATE`);
    return { link: "adopted", eventId: mapped, blocker: null };
  }
  const candidates = await tx.execute<YearEventCandidate>(yearEventCandidates(year, orgId, true));
  const plan = chooseYearEvent(null, [...candidates], year);
  return plan.link === "mint" ? mintYearEvent(tx, orgId, year) : plan;
}

/**
 * Insert the year's main event as an undated draft, with the backfill's id, slug and name, and the
 * provenance row that puts it in the year (`eventInYear`) before the camp_years row may exist.
 */
async function mintYearEvent(tx: Executor, orgId: string, year: number): Promise<YearEventTarget> {
  const eventId = campYearEventId(orgId, year);
  const slug = campYearEventSlug(year);
  const [taken] = await tx.execute<{ id_taken: boolean; slug_taken: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.events WHERE id = ${eventId}) AS id_taken,
           EXISTS (SELECT 1 FROM public.events WHERE org_id = ${orgId} AND slug = ${slug}) AS slug_taken`);
  if (taken?.id_taken) return { link: "blocked", eventId: null, blocker: "deterministic_event_id_collision" };
  if (taken?.slug_taken) return { link: "blocked", eventId: null, blocker: "canonical_event_slug_collision" };
  await tx.execute(sql`
    INSERT INTO public.events (id, org_id, slug, name, status)
    SELECT ${eventId}, o.id, ${slug}, left(o.name || ' ' || ${String(year)}, 190), 'draft'
      FROM public.organizations o WHERE o.id = ${orgId}`);
  await tx.execute(sql`
    INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
    VALUES (${orgId}, ${eventId}, ${year}, 'planning')`);
  return { link: "minted", eventId, blocker: null };
}

/**
 * Bring the year's main event, provenance and mapping in line with its camp_years row, in the
 * caller's transaction, after `linkYearEvent` chose `target`:
 * - finalized archives the event; active publishes a draft that has dates and a timezone, and
 *   otherwise leaves it draft with the mapping unresolved (`needs_dates`); planning changes nothing.
 * - a rolled-over year links `source_event_id` to the prior year's mapped event.
 * - `legacy_camp_year_details` and the mapping take the row's values and fingerprint, so a backfill
 *   rerun sees an unchanged source and keeps every id.
 */
export async function syncYearEvent(
  tx: Executor,
  orgId: string,
  year: number,
  target: YearEventTarget,
): Promise<YearEventSync> {
  const camp = await readCampYear(tx, orgId, year);
  const fingerprint = sourceFingerprint(camp.source_json);
  if (!target.eventId) {
    const blocker = target.blocker ?? YEAR_EVENT_AMBIGUOUS;
    await saveMapping(tx, orgId, year, { eventId: null, blocker, fingerprint });
    return { eventId: null, link: target.link, publication: null, blocker };
  }
  const event = await applyLifecycleStatus(tx, orgId, target.eventId, camp);
  if (event.status === "archived" && camp.status !== "finalized") {
    // The mapped event was archived on its own (`archiveOrgEvent`) while the year is still open. It
    // is read-only, so adding dates cannot publish it: report it blocked, not `needs_dates`.
    await upsertDetails(tx, orgId, event.id, year, camp);
    await saveMapping(tx, orgId, year, { eventId: event.id, blocker: YEAR_EVENT_ARCHIVED, fingerprint });
    return { eventId: event.id, link: "blocked", publication: null, blocker: YEAR_EVENT_ARCHIVED };
  }
  let blocker = await linkRolloverSource(tx, orgId, event, camp);
  const publication = camp.status === "active" ? (event.status === "published" ? "published" : "needs_dates") : null;
  if (!blocker && publication === "needs_dates") blocker = ACTIVE_YEAR_NEEDS_DATES;
  await upsertDetails(tx, orgId, event.id, year, camp);
  await saveMapping(tx, orgId, year, { eventId: event.id, blocker, fingerprint });
  return { eventId: event.id, link: target.link, publication, blocker };
}

/**
 * Mirror a camp year's row onto its mapped event's provenance and refresh the mapping fingerprint,
 * for an edit that is not a lifecycle transition (a lessons save). The event's status, dates and
 * slug, and the mapping's target, status and blocker, stay as the lifecycle or an admin left them:
 * running `syncYearEvent` here would publish an active year's dated draft without a Publish or
 * Activate action. The caller holds the year's event lock (`lockYearEventSet`).
 */
export async function mirrorYearProvenance(tx: Executor, orgId: string, year: number, eventId: string): Promise<void> {
  const camp = await readCampYear(tx, orgId, year);
  await upsertDetails(tx, orgId, eventId, year, camp);
  // A source-changed blocker records that the row differs from the one the event was mapped
  // from. Its fingerprint is that evidence, so a provenance-only save never replaces it.
  await tx.execute(sql`
    UPDATE public.event_migration_mappings
       SET source_fingerprint = CASE WHEN blocking_reason = ${SOURCE_CHANGED_AFTER_MAPPING}
             THEN source_fingerprint ELSE ${sourceFingerprint(camp.source_json)} END,
           owner = 'lifecycle', updated_at = now()
     WHERE source_table = 'camp_years' AND org_id = ${orgId} AND source_key = ${String(year)}`);
}

async function readCampYear(tx: Executor, orgId: string, year: number): Promise<CampYearRow> {
  const [row] = await tx.execute<CampYearRow>(sql`
    SELECT cy.status, cy.started_at::text, cy.finalized_at::text, cy.rolled_from_year, cy.lessons_learned,
           cy.created_at::text, to_jsonb(cy)::text AS source_json
      FROM public.camp_years cy WHERE cy.org_id = ${orgId} AND cy.year = ${year}`);
  if (!row) throw new Error(`Camp year ${year} has no row to sync`);
  return row;
}

async function applyLifecycleStatus(tx: Executor, orgId: string, eventId: string, camp: CampYearRow) {
  const [event] = await tx.execute<EventRow>(sql`
    SELECT id, status, start_date::text, end_date::text, timezone, source_event_id::text
      FROM public.events WHERE org_id = ${orgId} AND id = ${eventId} FOR UPDATE`);
  if (!event) throw new Error(`Event ${eventId} vanished while syncing its camp year`);
  if (camp.status === "finalized" && event.status !== "archived") {
    await tx.execute(sql`
      UPDATE public.events SET status = 'archived', archived_at = COALESCE(${camp.finalized_at}::timestamptz, now())
       WHERE org_id = ${orgId} AND id = ${eventId}`);
    return { ...event, status: "archived" };
  }
  const dated = event.start_date && event.end_date && event.timezone;
  if (camp.status === "active" && event.status === "draft" && dated) {
    await tx.execute(sql`
      UPDATE public.events SET status = 'published', published_at = now() WHERE org_id = ${orgId} AND id = ${eventId}`);
    return { ...event, status: "published" };
  }
  return event;
}

/** The backfill's rollover rule: link the predecessor, never overwrite a different one. */
async function linkRolloverSource(tx: Executor, orgId: string, event: EventRow, camp: CampYearRow) {
  if (camp.rolled_from_year === null) return null;
  const previous = await mappedYearEventId(tx, orgId, Number(camp.rolled_from_year));
  if (!previous) return "rollover_source_event_mapping_missing";
  if (previous === event.id) return "rollover_source_year_matches_target_year";
  if (event.source_event_id && event.source_event_id !== previous) {
    return "rollover_source_conflicts_with_existing_event_predecessor";
  }
  if (!event.source_event_id) {
    await tx.execute(sql`
      UPDATE public.events SET source_event_id = ${previous} WHERE org_id = ${orgId} AND id = ${event.id}`);
  }
  return null;
}

async function upsertDetails(tx: Executor, orgId: string, eventId: string, year: number, camp: CampYearRow) {
  await tx.execute(sql`
    INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status, started_at, finalized_at,
      rolled_from_year, lessons_learned, source_created_at)
    VALUES (${orgId}, ${eventId}, ${year}, ${camp.status}, ${camp.started_at}::timestamptz,
      ${camp.finalized_at}::timestamptz, ${camp.rolled_from_year}, ${camp.lessons_learned},
      ${camp.created_at}::timestamptz)
    ON CONFLICT (org_id, event_id) DO UPDATE SET
      source_year = EXCLUDED.source_year, source_status = EXCLUDED.source_status,
      started_at = EXCLUDED.started_at, finalized_at = EXCLUDED.finalized_at,
      rolled_from_year = EXCLUDED.rolled_from_year, lessons_learned = EXCLUDED.lessons_learned,
      source_created_at = EXCLUDED.source_created_at`);
}

async function saveMapping(
  tx: Executor,
  orgId: string,
  year: number,
  mapping: { eventId: string | null; blocker: string | null; fingerprint: string },
) {
  await tx.execute(sql`
    INSERT INTO public.event_migration_mappings (source_table, source_key, org_id, target_table, target_event_id,
      status, blocking_reason, source_fingerprint, owner)
    VALUES ('camp_years', ${String(year)}, ${orgId}, 'events', ${mapping.eventId},
      ${mapping.blocker ? "unresolved" : "mapped"}, ${mapping.blocker}, ${mapping.fingerprint}, 'lifecycle')
    ON CONFLICT (source_table, org_id, source_key) DO UPDATE SET
      target_table = EXCLUDED.target_table, target_event_id = EXCLUDED.target_event_id,
      target_participation_event_id = NULL, target_participation_id = NULL,
      status = EXCLUDED.status, blocking_reason = EXCLUDED.blocking_reason,
      source_fingerprint = EXCLUDED.source_fingerprint, owner = 'lifecycle', updated_at = now()`);
}
