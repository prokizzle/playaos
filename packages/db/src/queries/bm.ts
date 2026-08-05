/**
 * Burning Man reference data, served from Postgres (PLA-992).
 *
 * These are the ingested `bm_camps` / `bm_art` / `bm_events` tables (PLA-989),
 * filled by the pgmq edge consumer (PLA-990). Nothing here calls the Burning Man
 * API — that path is ingest-only now, so a slow or down upstream can no longer
 * stall a request.
 *
 * The tables are public reference data keyed by `(uid, year)`, not tenant data:
 * there is no `org_id` to scope by, and the RLS policies are `USING (true)`.
 *
 * Deliberately free of `next/cache`: the MCP server imports these and does not
 * run inside a Next.js request context. Lives here rather than in portal-data
 * for the same reason `public-directory.ts` does — this is public gift-layer
 * data read by `packages/mcp`, which carries no portal-data dependency.
 */

import { dbAdmin } from "@playa-os/db/client";
import { sql } from "drizzle-orm";

import type { BmResource } from "../bm-sync-health";
import { BM_EMBEDDING_MODEL, embedBmSearchQuery } from "./bm-embeddings";

/** Matches the widget/tool result cap the old in-memory path used. */
export const BM_RESULT_LIMIT = 50;

// `BmResource` is declared once, in the pure `../bm-sync-health` module (PLA-993),
// and re-exported here so existing `@playa-os/db` consumers keep resolving it.
// Declaring it in both places made `export *` from the package index ambiguous
// (TS2308). The pure module owns it because it carries no dbAdmin dependency.
export type { BmResource };

/**
 * Default year for "what's on the playa" questions.
 *
 * The house rule is to derive a year from the data rather than the server clock,
 * because a server clock is not the year a record belongs to. This is the
 * exception that proves it: a Burning Man event year *is* a calendar year, and
 * the question being asked is literally "what about this year". Deriving it from
 * the rows instead would answer a different question — it would silently show
 * last year's data and never surface that the current year is unpublished, which
 * is the exact failure this work exists to fix.
 */
export function currentBmYear(now: Date = new Date()): number {
  return now.getUTCFullYear();
}

/** One scheduled occurrence of an event; the BM API returns ISO-8601 strings. */
export interface BmOccurrence {
  start_time: string;
  end_time: string;
}

export interface BmEvent {
  uid: string;
  year: number;
  title: string;
  description: string | null;
  eventType: { label?: string } | null;
  occurrenceSet: BmOccurrence[];
  allDay: boolean;
  otherLocation: string | null;
  url: string | null;
  /** Joined `bm_camps.name`. Null when the event has no camp, or the uid is unknown for that year. */
  hostedByCampName: string | null;
  /** Joined `bm_art.name`. */
  locatedAtArtName: string | null;
}

/** Gallery image as returned by the BM API; `thumbnail_url` is what the UI renders. */
export interface BmImage {
  thumbnail_url?: string | null;
  gallery_ref?: string | null;
}

export interface BmArt {
  uid: string;
  year: number;
  name: string;
  artist: string | null;
  hometown: string | null;
  description: string | null;
  /** Raw BM location object (hour/minute/distance/gps); `locationString` is the rendered form. */
  location: Record<string, unknown> | null;
  locationString: string | null;
  images: BmImage[];
  url: string | null;
}

export interface BmCamp {
  uid: string;
  year: number;
  name: string;
  description: string | null;
  hometown: string | null;
  locationString: string | null;
  acceptingCampers: boolean;
  url: string | null;
}

/**
 * Why a bare empty list is not an acceptable answer.
 *
 * "No 2026 events" and "the sync has been broken for a week" look identical from
 * the rows alone, and they call for opposite reactions from whoever is reading.
 * `bm_sync_runs` is what tells them apart, so every list result carries one of
 * these rather than leaving the caller to guess.
 */
export type BmAvailability =
  /** Rows were returned. */
  | { state: "ok" }
  /** Upstream ran fine and genuinely has nothing for this year yet. */
  | { state: "not_published"; lastCheckedAt: string | null; fallback: BmFallback | null }
  /** The most recent sync attempt failed — the emptiness is ours, not theirs. */
  | { state: "sync_failing"; lastCheckedAt: string | null; error: string | null; fallback: BmFallback | null }
  /** No sync has ever run for this resource-year. */
  | { state: "never_synced"; fallback: BmFallback | null };

/** The most recent year that does have data, so an empty current year can still offer something. */
export interface BmFallback {
  year: number;
  count: number;
}

export interface BmListResult<T> {
  items: T[];
  total: number;
  availability: BmAvailability;
}

const TABLE: Record<BmResource, string> = {
  camp: "bm_camps",
  art: "bm_art",
  event: "bm_events",
};

async function hybridRankJoin(resource: BmResource, year: number, query: string, alias: "a" | "c" | "e") {
  const embedding = await embedBmSearchQuery(query);
  const vector = embedding
    ? sql`${JSON.stringify(embedding)}::extensions.vector(512)`
    : sql`NULL::extensions.vector(512)`;
  return sql`JOIN public.search_bm_hybrid(
    ${resource}, ${year}, ${query}, ${vector}, ${BM_EMBEDDING_MODEL}
  ) rank ON rank.uid = ${sql.raw(`${alias}.uid`)} AND rank.year = ${sql.raw(`${alias}.year`)}`;
}

/**
 * Most recent year with rows, for the "we don't have this year, but here's what
 * we do have" fallback. Derived from the data, never from the server clock.
 */
async function findFallbackYear(resource: BmResource, excludeYear: number): Promise<BmFallback | null> {
  const rows = await dbAdmin.execute<{ year: number; count: number }>(sql`
    SELECT year, count(*)::int AS count
    FROM ${sql.raw(`public.${TABLE[resource]}`)}
    WHERE year <> ${excludeYear}
    GROUP BY year
    ORDER BY year DESC
    LIMIT 1
  `);
  const row = rows[0];
  return row ? { year: Number(row.year), count: Number(row.count) } : null;
}

/**
 * Classify an empty result using the sync log. Only called when a query returned
 * nothing, so the happy path costs no extra queries.
 */
async function explainEmpty(resource: BmResource, year: number): Promise<BmAvailability> {
  const runs = await dbAdmin.execute<{
    status: string;
    error: string | null;
    finished_at: string | null;
    started_at: string;
  }>(sql`
    SELECT status, error, finished_at, started_at
    FROM public.bm_sync_runs
    WHERE resource = ${resource} AND year = ${year}
    ORDER BY started_at DESC
    LIMIT 1
  `);

  const fallback = await findFallbackYear(resource, year);
  const latest = runs[0];
  if (!latest) return { state: "never_synced", fallback };

  // A `running` row is an attempt in flight (or one that died mid-flight); treat
  // it as "not published" rather than a failure until it actually reports one.
  if (latest.status === "failed") {
    return {
      state: "sync_failing",
      lastCheckedAt: latest.finished_at ?? latest.started_at,
      error: latest.error,
      fallback,
    };
  }
  return { state: "not_published", lastCheckedAt: latest.finished_at ?? latest.started_at, fallback };
}

async function availabilityFor(resource: BmResource, year: number, total: number): Promise<BmAvailability> {
  return total > 0 ? { state: "ok" } : explainEmpty(resource, year);
}

/**
 * Availability for a result the caller narrowed with a search or filter.
 *
 * "Zero matches for your filter" and "we hold nothing for this year" are
 * different answers, and `explainEmpty` only knows how to say the second one.
 * Reporting `not_published` for a filtered miss tells an agent the year is
 * unpublished — which is wrong, and it would then stop asking. So when a filter
 * is active and matched nothing, confirm whether the year has ANY rows first;
 * only a genuinely empty year gets the sync-state explanation.
 *
 * Costs one extra count, and only on the filtered-and-empty path.
 */
async function filteredAvailabilityFor(
  resource: BmResource,
  year: number,
  total: number,
  filtered: boolean,
): Promise<BmAvailability> {
  if (total > 0) return { state: "ok" };
  if (!filtered) return explainEmpty(resource, year);

  const rows = await dbAdmin.execute<{ count: number }>(sql`
    SELECT count(*)::int AS count FROM ${sql.raw(`public.${TABLE[resource]}`)} WHERE year = ${year}
  `);
  // The year has data; the filter simply excluded all of it.
  return Number(rows[0]?.count ?? 0) > 0 ? { state: "ok" } : explainEmpty(resource, year);
}

/**
 * Resolve `total` for a page that came back empty.
 *
 * `count(*) OVER ()` only produces a value when there is at least one row, so an
 * offset past the end of the result set yields `total = 0` — which is
 * indistinguishable from "this year has no data" and would make page 99 of a
 * populated year report `not_published`. Only reached on an empty page, so the
 * common case still costs one query.
 */
async function totalForEmptyPage(from: ReturnType<typeof sql>, where: ReturnType<typeof sql>): Promise<number> {
  const rows = await dbAdmin.execute<{ total: number }>(sql`
    SELECT count(*)::int AS total FROM ${from} ${where}
  `);
  return rows[0] ? Number(rows[0].total) : 0;
}

export interface BmListOptions {
  year: number;
  query?: string;
  limit?: number;
  /** Row offset for paginated callers. `total` is the full match count, not the page size. */
  offset?: number;
}

/**
 * `start_time` orders by the first entry in `occurrence_set`, which is what a
 * member browsing "what's on" expects. `title` is alphabetical, which suits a
 * search-result list where the caller supplied a query. Defaulting to `title`
 * and letting the portal opt into `start_time` keeps the pre-PLA-992 ordering of
 * the member events page intact.
 */
export type BmEventOrder = "title" | "start_time";

export interface BmEventListOptions extends BmListOptions {
  /** Exact `event_type->>'label'` match, applied in SQL so `total` stays the filtered count. */
  eventType?: string;
  orderBy?: BmEventOrder;
  /** Playa-local calendar day (YYYY-MM-DD): keep events with an occurrence starting that day. */
  day?: string;
  /**
   * Playa-local start-hour window `[from, to)`, 0–23. `from > to` wraps midnight
   * (22→2 means "starting 10pm–2am"), which is how anyone asks about parties.
   * Both bounds required together; the tool layer validates that.
   */
  startHourFrom?: number;
  startHourTo?: number;
}

/**
 * Occurrence timestamps are UTC ISO strings; questions about "Tuesday" or
 * "tonight" are playa-local. Black Rock City runs on Pacific time.
 */
const PLAYA_TZ = "America/Los_Angeles";

/**
 * EXISTS filter over `occurrence_set` for day / start-hour-window options.
 * Returns an empty fragment when no time filter is requested so the common
 * path stays a plain year scan.
 */
function occurrenceMatch(day?: string, from?: number, to?: number) {
  const hasWindow = from !== undefined && to !== undefined;
  if (day === undefined && !hasWindow) return sql``;
  if (hasWindow && from === to) {
    // [x, x) is the empty window; generating `hour >= x AND hour < x` would
    // silently return zero rows and read as "nothing on".
    throw new Error("startHourFrom and startHourTo must differ (equal bounds are an empty window)");
  }
  const local = sql`((occ->>'start_time')::timestamptz AT TIME ZONE ${PLAYA_TZ})`;
  const hour = sql`extract(hour FROM ${local})`;

  // day + wrapping window means "that day's night": the day's evening leg plus
  // the small hours of the FOLLOWING date. Without this, "Tuesday, 22→2" would
  // match Tuesday 00:30 (Monday night) and miss Wednesday 01:00 (Tuesday night).
  if (day !== undefined && hasWindow && from !== undefined && to !== undefined && from > to) {
    return sql`AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(e.occurrence_set) occ
    WHERE (${local}::date = ${day}::date AND ${hour} >= ${from})
       OR (${local}::date = ${day}::date + 1 AND ${hour} < ${to})
  )`;
  }

  const dayMatch = day === undefined ? sql`` : sql`AND ${local}::date = ${day}::date`;
  let hourMatch = sql``;
  if (hasWindow && from !== undefined && to !== undefined) {
    hourMatch =
      from <= to ? sql`AND ${hour} >= ${from} AND ${hour} < ${to}` : sql`AND (${hour} >= ${from} OR ${hour} < ${to})`; // window wraps midnight
  }
  return sql`AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(e.occurrence_set) occ
    WHERE true ${dayMatch} ${hourMatch}
  )`;
}

/**
 * Distinct event-type labels for a year, for a filter dropdown.
 *
 * Derived from the rows rather than a hardcoded list: the BM API adds types
 * between years, and a stale constant would silently hide events.
 */
export async function listBmEventTypes(year: number): Promise<string[]> {
  const rows = await dbAdmin.execute<{ label: string }>(sql`
    SELECT DISTINCT event_type->>'label' AS label
    FROM public.bm_events
    WHERE year = ${year} AND event_type->>'label' IS NOT NULL
    ORDER BY label
  `);
  return rows.map((r) => r.label);
}

export interface BmPlayaStats {
  year: number;
  totals: { events: number; camps: number; art: number };
  /** Event count per `event_type` label, descending. */
  eventTypes: Array<{ label: string; count: number }>;
  /** Occurrence count per playa-local start hour (0–23); hours with none are omitted. */
  startHours: Array<{ hour: number; count: number }>;
  /** Camps hosting the most events, descending. */
  topHostCamps: Array<{ name: string; events: number }>;
  availability: BmAvailability;
}

/**
 * One-call orientation stats for a year (PLA-1016). Exists so "what's the
 * shape of the week" questions cost ~200 tokens instead of a 50-row list call:
 * the type histogram, the daily rhythm, and who the hub camps are.
 */
export async function bmPlayaStats(year: number): Promise<BmPlayaStats> {
  const [totalsRows, typeRows, hourRows, hubRows] = await Promise.all([
    dbAdmin.execute<{ events: number; camps: number; art: number }>(sql`
      SELECT (SELECT count(*) FROM public.bm_events WHERE year = ${year})::int AS events,
             (SELECT count(*) FROM public.bm_camps  WHERE year = ${year})::int AS camps,
             (SELECT count(*) FROM public.bm_art    WHERE year = ${year})::int AS art
    `),
    dbAdmin.execute<{ label: string; count: number }>(sql`
      SELECT event_type->>'label' AS label, count(*)::int AS count
      FROM public.bm_events
      WHERE year = ${year} AND event_type->>'label' IS NOT NULL
      GROUP BY 1 ORDER BY count DESC
    `),
    dbAdmin.execute<{ hour: number; count: number }>(sql`
      SELECT extract(hour FROM ((occ->>'start_time')::timestamptz AT TIME ZONE ${PLAYA_TZ}))::int AS hour,
             count(*)::int AS count
      FROM public.bm_events, jsonb_array_elements(occurrence_set) occ
      WHERE year = ${year}
      GROUP BY 1 ORDER BY 1
    `),
    dbAdmin.execute<{ name: string; events: number }>(sql`
      SELECT c.name, count(*)::int AS events
      FROM public.bm_events e
      JOIN public.bm_camps c ON c.uid = e.hosted_by_camp_uid AND c.year = e.year
      WHERE e.year = ${year}
      -- Group by uid, not name: two camps can share a display name, and a
      -- leaderboard that merges them reports one camp hosting both their events.
      GROUP BY c.uid, c.name ORDER BY events DESC, c.name
      LIMIT 10
    `),
  ]);

  const totals = totalsRows[0] ?? { events: 0, camps: 0, art: 0 };
  return {
    year,
    totals: { events: Number(totals.events), camps: Number(totals.camps), art: Number(totals.art) },
    eventTypes: typeRows.map((r) => ({ label: r.label, count: Number(r.count) })),
    startHours: hourRows.map((r) => ({ hour: Number(r.hour), count: Number(r.count) })),
    topHostCamps: hubRows.map((r) => ({ name: r.name, events: Number(r.events) })),
    availability: await availabilityFor("event", year, Number(totals.events)),
  };
}

/**
 * Events for a year, with camp and art names resolved.
 *
 * The join is `LEFT` and scoped to the same `year` on both sides: `hosted_by_camp_uid`
 * is a soft reference with no FK, so an event can name a camp that was dropped from
 * that year's data. A `LEFT` join keeps the event and leaves the name null rather
 * than silently dropping it from the list.
 *
 * Search matches the event's own vector OR the joined camp's, which is how "camp
 * name" participates without denormalising it into `bm_events`.
 */
export async function listBmEvents({
  year,
  query,
  limit = BM_RESULT_LIMIT,
  offset = 0,
  orderBy = "title",
  eventType,
  day,
  startHourFrom,
  startHourTo,
}: BmEventListOptions): Promise<BmListResult<BmEvent>> {
  const normalizedQuery = query?.trim();
  const rankJoin = normalizedQuery ? await hybridRankJoin("event", year, normalizedQuery, "e") : sql``;
  const typeMatch = eventType ? sql`AND e.event_type->>'label' = ${eventType}` : sql``;
  const occMatch = occurrenceMatch(day, startHourFrom, startHourTo);
  const from = sql`public.bm_events e
    LEFT JOIN public.bm_camps c ON c.uid = e.hosted_by_camp_uid AND c.year = e.year
    LEFT JOIN public.bm_art a ON a.uid = e.located_at_art_uid AND a.year = e.year
    ${rankJoin}`;
  const order = normalizedQuery
    ? sql`rank.score DESC, e.title`
    : sql.raw(orderBy === "start_time" ? "e.occurrence_set->0->>'start_time' NULLS LAST, e.title" : "e.title");

  const rows = await dbAdmin.execute<{
    uid: string;
    year: number;
    title: string;
    description: string | null;
    event_type: { label?: string } | null;
    occurrence_set: BmOccurrence[] | null;
    all_day: boolean;
    other_location: string | null;
    url: string | null;
    hosted_by_camp_name: string | null;
    located_at_art_name: string | null;
    total: number;
  }>(sql`
    SELECT e.uid, e.year, e.title, e.description, e.event_type, e.occurrence_set,
           e.all_day, e.other_location, e.url,
           c.name AS hosted_by_camp_name,
           a.name AS located_at_art_name,
           count(*) OVER ()::int AS total
    FROM ${from}
    WHERE e.year = ${year}
    ${typeMatch}
    ${occMatch}
    ORDER BY ${order}
    LIMIT ${limit} OFFSET ${offset}
  `);

  const total =
    rows[0] !== undefined
      ? Number(rows[0].total)
      : offset > 0
        ? await totalForEmptyPage(from, sql`WHERE e.year = ${year} ${typeMatch} ${occMatch}`)
        : 0;
  return {
    items: rows.map((r) => ({
      uid: r.uid,
      year: Number(r.year),
      title: r.title,
      description: r.description,
      eventType: r.event_type,
      occurrenceSet: r.occurrence_set ?? [],
      allDay: r.all_day,
      otherLocation: r.other_location,
      url: r.url,
      hostedByCampName: r.hosted_by_camp_name,
      locatedAtArtName: r.located_at_art_name,
    })),
    total,
    availability: await filteredAvailabilityFor(
      "event",
      year,
      total,
      Boolean(query?.trim() || eventType || day || startHourFrom !== undefined),
    ),
  };
}

export async function listBmArt({
  year,
  query,
  limit = BM_RESULT_LIMIT,
  offset = 0,
}: BmListOptions): Promise<BmListResult<BmArt>> {
  const normalizedQuery = query?.trim();
  const rankJoin = normalizedQuery ? await hybridRankJoin("art", year, normalizedQuery, "a") : sql``;
  const from = sql`public.bm_art a ${rankJoin}`;

  const rows = await dbAdmin.execute<{
    uid: string;
    year: number;
    name: string;
    artist: string | null;
    description: string | null;
    hometown: string | null;
    location: Record<string, unknown> | null;
    location_string: string | null;
    images: BmImage[] | null;
    url: string | null;
    total: number;
  }>(sql`
    SELECT a.uid, a.year, a.name, a.artist, a.hometown, a.description, a.location, a.location_string, a.images, a.url,
           count(*) OVER ()::int AS total
    FROM ${from}
    WHERE a.year = ${year}
    ORDER BY ${normalizedQuery ? sql`rank.score DESC, a.name` : sql`a.name`}
    LIMIT ${limit} OFFSET ${offset}
  `);

  const total =
    rows[0] !== undefined
      ? Number(rows[0].total)
      : offset > 0
        ? await totalForEmptyPage(from, sql`WHERE a.year = ${year}`)
        : 0;
  return {
    items: rows.map((r) => ({
      uid: r.uid,
      year: Number(r.year),
      name: r.name,
      artist: r.artist,
      hometown: r.hometown,
      description: r.description,
      location: r.location,
      locationString: r.location_string,
      images: r.images ?? [],
      url: r.url,
    })),
    total,
    availability: await filteredAvailabilityFor("art", year, total, Boolean(query?.trim())),
  };
}

export interface BmCampListOptions extends BmListOptions {
  /** Narrow to camps that flagged themselves as taking new campers. */
  acceptingCampersOnly?: boolean;
}

export async function listBmCamps({
  year,
  query,
  limit = BM_RESULT_LIMIT,
  offset = 0,
  acceptingCampersOnly,
}: BmCampListOptions): Promise<BmListResult<BmCamp>> {
  const normalizedQuery = query?.trim();
  const rankJoin = normalizedQuery ? await hybridRankJoin("camp", year, normalizedQuery, "c") : sql``;
  const from = sql`public.bm_camps c ${rankJoin}`;
  const accepting = acceptingCampersOnly ? sql`AND c.accepting_campers` : sql``;

  const rows = await dbAdmin.execute<{
    uid: string;
    year: number;
    name: string;
    description: string | null;
    hometown: string | null;
    location_string: string | null;
    accepting_campers: boolean;
    url: string | null;
    total: number;
  }>(sql`
    SELECT c.uid, c.year, c.name, c.description, c.hometown, c.location_string, c.accepting_campers, c.url,
           count(*) OVER ()::int AS total
    FROM ${from}
    WHERE c.year = ${year}
    ${accepting}
    ORDER BY ${normalizedQuery ? sql`rank.score DESC, c.name` : sql`c.name`}
    LIMIT ${limit} OFFSET ${offset}
  `);

  const total =
    rows[0] !== undefined
      ? Number(rows[0].total)
      : offset > 0
        ? await totalForEmptyPage(from, sql`WHERE c.year = ${year} ${accepting}`)
        : 0;
  return {
    items: rows.map((r) => ({
      uid: r.uid,
      year: Number(r.year),
      name: r.name,
      description: r.description,
      hometown: r.hometown,
      locationString: r.location_string,
      acceptingCampers: r.accepting_campers,
      url: r.url,
    })),
    total,
    availability: await filteredAvailabilityFor("camp", year, total, Boolean(query?.trim() || acceptingCampersOnly)),
  };
}

/**
 * Human-readable copy for an empty result. Kept next to the classification so the
 * two never drift: every state the type allows has wording here.
 */
export function describeAvailability(availability: BmAvailability, resource: BmResource, year: number): string | null {
  if (availability.state === "ok") return null;
  const noun = resource === "camp" ? "camps" : resource === "art" ? "art installations" : "events";
  const offer = availability.fallback
    ? ` In ${availability.fallback.year} there were ${availability.fallback.count.toLocaleString("en-US")}.`
    : "";

  switch (availability.state) {
    case "not_published":
      return `No ${year} ${noun} have been published yet — Burning Man typically publishes these closer to the event.${offer}`;
    case "sync_failing":
      return `We could not refresh ${year} ${noun} from Burning Man on the last attempt, so this list may be incomplete.${offer}`;
    case "never_synced":
      return `We have not fetched ${year} ${noun} from Burning Man yet.${offer}`;
  }
}

/**
 * Look up one event by uid, newest year first.
 *
 * The Deep Research id scheme is `event:<uid>` with no year, but the primary key
 * is `(uid, year)` — the same installation or event can recur across years. The
 * newest row is the right answer for a bare uid, and keeping the id scheme
 * unchanged avoids invalidating references already handed out to connectors.
 */
export async function getBmEventByUid(uid: string): Promise<BmEvent | null> {
  const { items } = await listBmEventsByUid(uid);
  return items[0] ?? null;
}

async function listBmEventsByUid(uid: string): Promise<{ items: BmEvent[] }> {
  const rows = await dbAdmin.execute<{
    uid: string;
    year: number;
    title: string;
    description: string | null;
    event_type: { label?: string } | null;
    occurrence_set: BmOccurrence[] | null;
    all_day: boolean;
    other_location: string | null;
    url: string | null;
    hosted_by_camp_name: string | null;
    located_at_art_name: string | null;
  }>(sql`
    SELECT e.uid, e.year, e.title, e.description, e.event_type, e.occurrence_set,
           e.all_day, e.other_location, e.url,
           c.name AS hosted_by_camp_name,
           a.name AS located_at_art_name
    FROM public.bm_events e
    LEFT JOIN public.bm_camps c ON c.uid = e.hosted_by_camp_uid AND c.year = e.year
    LEFT JOIN public.bm_art   a ON a.uid = e.located_at_art_uid AND a.year = e.year
    WHERE e.uid = ${uid}
    ORDER BY e.year DESC
    LIMIT 1
  `);
  return {
    items: rows.map((r) => ({
      uid: r.uid,
      year: Number(r.year),
      title: r.title,
      description: r.description,
      eventType: r.event_type,
      occurrenceSet: r.occurrence_set ?? [],
      allDay: r.all_day,
      otherLocation: r.other_location,
      url: r.url,
      hostedByCampName: r.hosted_by_camp_name,
      locatedAtArtName: r.located_at_art_name,
    })),
  };
}

/** Look up one art installation by uid, newest year first. See {@link getBmEventByUid}. */
export async function getBmArtByUid(uid: string): Promise<BmArt | null> {
  const rows = await dbAdmin.execute<{
    uid: string;
    year: number;
    name: string;
    artist: string | null;
    hometown: string | null;
    description: string | null;
    location: Record<string, unknown> | null;
    location_string: string | null;
    images: BmImage[] | null;
    url: string | null;
  }>(sql`
    SELECT uid, year, name, artist, hometown, description, location, location_string, images, url
    FROM public.bm_art
    WHERE uid = ${uid}
    ORDER BY year DESC
    LIMIT 1
  `);
  const r = rows[0];
  return r
    ? {
        uid: r.uid,
        year: Number(r.year),
        name: r.name,
        artist: r.artist,
        hometown: r.hometown,
        description: r.description,
        location: r.location,
        locationString: r.location_string,
        images: r.images ?? [],
        url: r.url,
      }
    : null;
}

/**
 * Why "no neighbours" needs the same treatment as `BmAvailability`.
 *
 * `bm_similar_items` returns zero rows both when the seed has no vector yet and
 * when it genuinely has no neighbours. Those call for opposite reactions — wait
 * for the backfill, versus accept the answer — and PLA-1034 is what happens when
 * a pipeline's silence is indistinguishable from its success. So the seed's
 * embedding state is checked explicitly rather than inferred from an empty list.
 */
export type BmSimilarAvailability =
  /** Neighbours were returned. */
  | { state: "ok" }
  /** No such uid in the mirror for that resource-year. */
  | { state: "seed_not_found" }
  /** The seed exists but has not been embedded yet — ask again after the backfill. */
  | { state: "seed_not_embedded" }
  /** The seed is embedded and nothing else in this resource-year is. */
  | { state: "no_neighbours" };

export interface BmSimilarResult<T> {
  items: (T & { score: number; why: string[] })[];
  availability: BmSimilarAvailability;
}

/**
 * Human-readable reasons a neighbour surfaced.
 *
 * Deliberately modest: the ranking is pure embedding cosine, so the only honest
 * primary reason is semantic similarity. Structural agreement is added only when
 * it is actually true, never invented. The withdrawn D4 graph (PLA-1017) would
 * have supplied co-occurrence reasons; it does not exist, so we do not claim it.
 */
export function similarReason(matched: boolean, bare: string, label: string | null | undefined): string | null {
  if (!matched) return null;
  // Naming the shared thing is the point of the reason. hosted_by_camp_uid is a
  // soft reference and event_type is jsonb, so a match can be real while the
  // joined name or label is null — "same camp (null)" is worse than no
  // parenthetical, so degrade to the bare reason.
  return label ? `${bare} (${label})` : bare;
}

function similarWhy(score: number, extras: (string | null)[]): string[] {
  const strength = score >= 0.75 ? "very similar" : score >= 0.6 ? "similar" : "loosely similar";
  return [`${strength} description`, ...extras.filter((e): e is string => Boolean(e))];
}

async function seedAvailability(
  resource: BmResource,
  year: number,
  seedUid: string,
): Promise<Exclude<BmSimilarAvailability, { state: "ok" }> | null> {
  const [row] = await dbAdmin.execute<{ exists_in_mirror: boolean; embedded: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.${sql.raw(TABLE[resource])} t WHERE t.uid = ${seedUid} AND t.year = ${year})
             AS exists_in_mirror,
           public.bm_has_embedding(${resource}, ${year}, ${seedUid}) AS embedded
  `);
  if (!row?.exists_in_mirror) return { state: "seed_not_found" };
  if (!row.embedded) return { state: "seed_not_embedded" };
  return null;
}

/** Camps whose description embeds closest to the seed camp's. */
export async function listSimilarBmCamps({
  year,
  seedUid,
  limit = 10,
}: {
  year: number;
  seedUid: string;
  limit?: number;
}): Promise<BmSimilarResult<BmCamp>> {
  const blocked = await seedAvailability("camp", year, seedUid);
  if (blocked) return { items: [], availability: blocked };

  const rows = await dbAdmin.execute<{
    uid: string;
    year: number;
    name: string;
    description: string | null;
    hometown: string | null;
    location_string: string | null;
    accepting_campers: boolean;
    url: string | null;
    score: number;
    same_hometown: boolean;
  }>(sql`
    SELECT c.uid, c.year, c.name, c.description, c.hometown, c.location_string,
           c.accepting_campers, c.url, s.score,
           (c.hometown IS NOT NULL AND c.hometown = seed.hometown) AS same_hometown
    FROM public.bm_similar_items(${"camp"}, ${year}, ${seedUid}, ${limit}) s
    JOIN public.bm_camps c ON c.uid = s.uid AND c.year = ${year}
    CROSS JOIN (SELECT hometown FROM public.bm_camps WHERE uid = ${seedUid} AND year = ${year}) seed
    ORDER BY s.score DESC, c.uid
  `);

  return {
    items: rows.map((r) => ({
      uid: r.uid,
      year: Number(r.year),
      name: r.name,
      description: r.description,
      hometown: r.hometown,
      locationString: r.location_string,
      acceptingCampers: r.accepting_campers,
      url: r.url,
      score: Number(r.score),
      why: similarWhy(Number(r.score), [r.same_hometown ? `also from ${r.hometown}` : null]),
    })),
    availability: rows.length > 0 ? { state: "ok" } : { state: "no_neighbours" },
  };
}

/** Events whose description embeds closest to the seed event's. */
export async function listSimilarBmEvents({
  year,
  seedUid,
  limit = 10,
}: {
  year: number;
  seedUid: string;
  limit?: number;
}): Promise<BmSimilarResult<Pick<BmEvent, "uid" | "year" | "title" | "eventType" | "hostedByCampName">>> {
  const blocked = await seedAvailability("event", year, seedUid);
  if (blocked) return { items: [], availability: blocked };

  const rows = await dbAdmin.execute<{
    uid: string;
    year: number;
    title: string;
    event_type: { label?: string } | null;
    hosted_by_camp_name: string | null;
    score: number;
    same_type: boolean;
    same_camp: boolean;
  }>(sql`
    SELECT e.uid, e.year, e.title, e.event_type, hc.name AS hosted_by_camp_name, s.score,
           (e.event_type->>'label' IS NOT NULL AND e.event_type->>'label' = seed.type_label) AS same_type,
           (e.hosted_by_camp_uid IS NOT NULL AND e.hosted_by_camp_uid = seed.camp_uid) AS same_camp
    FROM public.bm_similar_items(${"event"}, ${year}, ${seedUid}, ${limit}) s
    JOIN public.bm_events e ON e.uid = s.uid AND e.year = ${year}
    LEFT JOIN public.bm_camps hc ON hc.uid = e.hosted_by_camp_uid AND hc.year = ${year}
    CROSS JOIN (
      SELECT event_type->>'label' AS type_label, hosted_by_camp_uid AS camp_uid
      FROM public.bm_events WHERE uid = ${seedUid} AND year = ${year}
    ) seed
    ORDER BY s.score DESC, e.uid
  `);

  return {
    items: rows.map((r) => ({
      uid: r.uid,
      year: Number(r.year),
      title: r.title,
      eventType: r.event_type,
      hostedByCampName: r.hosted_by_camp_name,
      score: Number(r.score),
      why: similarWhy(Number(r.score), [
        similarReason(r.same_type, "same type", r.event_type?.label),
        similarReason(r.same_camp, "same camp", r.hosted_by_camp_name),
      ]),
    })),
    availability: rows.length > 0 ? { state: "ok" } : { state: "no_neighbours" },
  };
}

/**
 * Sibling of {@link describeAvailability} for similar-item lookups. Exhaustive
 * on the union for the same reason: an unexplained empty list is the failure
 * mode this whole result type exists to prevent.
 */
export function describeSimilarAvailability(
  availability: BmSimilarAvailability,
  resource: Extract<BmResource, "camp" | "event">,
  seedUid: string,
  year: number,
): string | null {
  if (availability.state === "ok") return null;
  const noun = resource === "camp" ? "camp" : "event";

  switch (availability.state) {
    case "seed_not_found":
      return `No ${year} ${noun} matches uid ${seedUid}. Check the uid, or try a different year — the same ${noun} can recur across years under a different row.`;
    case "seed_not_embedded":
      return `That ${noun} has not been indexed for similarity yet, so we cannot compare it. Indexing runs hourly; try again shortly.`;
    case "no_neighbours":
      return `Nothing else in ${year} has been indexed for similarity yet, so there is nothing to compare against.`;
  }
}
