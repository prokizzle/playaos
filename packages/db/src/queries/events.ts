import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import type { Tx } from "../plan-limits";
import { legacyCampYearDetails } from "../schema/event-migration";
import { eventParticipations, MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "../schema/event-participation";
import { events } from "../schema/events";

/** List an organization's operational events. Tenant ownership is always part of the query. */
export async function listEvents(orgId: string) {
  return dbAdmin.select().from(events).where(eq(events.orgId, orgId)).orderBy(asc(events.startDate), asc(events.slug));
}

/** A canonical event lookup. An event ID without its owning org is never sufficient. */
export async function getEventById(orgId: string, eventId: string) {
  const [event] = await dbAdmin
    .select()
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .limit(1);

  return event;
}

/** List participation for exactly one org-owned event, optionally narrowed by lifecycle status. */
export async function listEventParticipations(
  orgId: string,
  eventId: string,
  options: { status?: (typeof eventParticipations.$inferSelect.status)[] } = {},
) {
  const conditions = [eq(eventParticipations.orgId, orgId), eq(eventParticipations.eventId, eventId)];
  if (options.status) conditions.push(inArray(eventParticipations.status, options.status));

  return dbAdmin
    .select()
    .from(eventParticipations)
    .where(and(...conditions))
    .orderBy(asc(eventParticipations.createdAt), asc(eventParticipations.id));
}

/** List published events for which this org-scoped profile has a member-visible participation record. */
export async function listMemberEvents(orgId: string, profileId: string) {
  return dbAdmin
    .select({ id: events.id, name: events.name, startDate: events.startDate, endDate: events.endDate })
    .from(events)
    .innerJoin(
      eventParticipations,
      and(
        eq(eventParticipations.orgId, events.orgId),
        eq(eventParticipations.eventId, events.id),
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.profileId, profileId),
        inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
      ),
    )
    .where(and(eq(events.orgId, orgId), eq(events.status, "published")))
    .orderBy(asc(events.startDate), asc(events.slug));
}

export type LegacyCampYearEventResolution =
  | { status: "matched"; event: { id: string; orgId: string; name: string; slug: string; sourceYear: number } }
  | { status: "missing" }
  | { status: "ambiguous" };

/**
 * Transitional adapter for a year-based camp contract. It resolves only the explicit historical
 * main-event provenance mapping. It does not select an event by date, status, or server year.
 */
export async function resolveLegacyCampYearEvent(orgId: string, year: number): Promise<LegacyCampYearEventResolution> {
  const matches = await dbAdmin
    .select({
      id: events.id,
      orgId: events.orgId,
      name: events.name,
      slug: events.slug,
      sourceYear: legacyCampYearDetails.sourceYear,
    })
    .from(legacyCampYearDetails)
    .innerJoin(events, and(eq(events.orgId, legacyCampYearDetails.orgId), eq(events.id, legacyCampYearDetails.eventId)))
    .where(and(eq(legacyCampYearDetails.orgId, orgId), eq(legacyCampYearDetails.sourceYear, year)))
    .limit(2);

  if (matches.length === 0) return { status: "missing" };
  if (matches.length > 1) return { status: "ambiguous" };
  const event = matches[0];
  if (!event) return { status: "missing" };
  return { status: "matched", event };
}

/** An org-owned event that a year-only request could mean. */
export interface YearEventCandidate {
  id: string;
  name: string;
  slug: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
}

/**
 * Resolution of a year-only request (ADR-132). `missing` is not an error: the caller keeps its
 * annual (null event) path. Only `ambiguous` must be rejected; never pick one of its candidates.
 */
export type YearOnlyEventResolution =
  | { status: "matched"; event: YearEventCandidate }
  | { status: "missing" }
  | { status: "ambiguous"; candidates: YearEventCandidate[] };

// Same bounds the published event-scope contract enforces (ADR-132). The DB layer
// cannot import them from portal-data, so they are mirrored here and guarded in tests.
const MIN_EVENT_YEAR = 2000;
const MAX_EVENT_YEAR = 2100;

function assertValidEventYear(year: number): void {
  if (!Number.isInteger(year) || year < MIN_EVENT_YEAR || year > MAX_EVENT_YEAR) {
    throw new RangeError(`Year must be an integer between ${MIN_EVENT_YEAR} and ${MAX_EVENT_YEAR}, got ${year}`);
  }
}

/** An event belongs to a year by its legacy camp-year provenance or by its start date. */
export function eventInYear(year: number) {
  return or(
    and(gte(events.startDate, `${year}-01-01`), lte(events.startDate, `${year}-12-31`)),
    sql`EXISTS (SELECT 1 FROM ${legacyCampYearDetails} WHERE ${legacyCampYearDetails.orgId} = ${events.orgId} AND ${legacyCampYearDetails.eventId} = ${events.id} AND ${legacyCampYearDetails.sourceYear} = ${year})`,
  );
}

/**
 * Candidates for a year-only request: the explicit legacy camp-year provenance mapping, plus every
 * org event whose start date falls in that year, one row per event. Status is not filtered, so a
 * draft or archived event still makes the year ambiguous; callers decide what to disclose.
 */
export async function resolveYearOnlyEvent(
  orgId: string,
  year: number,
  /** A caller already in a transaction passes it, so the read uses that connection. */
  db: Pick<Tx, "select"> = dbAdmin,
): Promise<YearOnlyEventResolution> {
  assertValidEventYear(year);
  // No limit: ADR-132 promises the 409 lists every candidate so a client can retry with any
  // of them without another lookup. Truncating would silently hide selectable events.
  const candidates = await db
    .select({
      id: events.id,
      name: events.name,
      slug: events.slug,
      status: events.status,
      startDate: events.startDate,
      endDate: events.endDate,
    })
    .from(events)
    .where(and(eq(events.orgId, orgId), eventInYear(year)))
    .orderBy(asc(events.startDate), asc(events.slug));

  const [first] = candidates;
  if (!first) return { status: "missing" };
  if (candidates.length > 1) return { status: "ambiguous", candidates };
  return { status: "matched", event: first };
}

/**
 * An event nothing ties to a year: no start date and no legacy camp-year mapping. It is never a
 * year-only candidate (it would make every year ambiguous), but it accepts any explicitly
 * requested year, which is the only way to give it one (playa-0i3qp.22).
 */
function eventHasNoYear() {
  return and(
    isNull(events.startDate),
    sql`NOT EXISTS (SELECT 1 FROM ${legacyCampYearDetails} WHERE ${legacyCampYearDetails.orgId} = ${events.orgId} AND ${legacyCampYearDetails.eventId} = ${events.id})`,
  );
}

/**
 * Whether an org-owned event accepts `year`: the {@link resolveYearOnlyEvent} rule, or the event
 * has no year of its own. A dated event, or an undated one mapped to a legacy year, must match.
 */
export async function eventMatchesYear(orgId: string, eventId: string, year: number): Promise<boolean> {
  assertValidEventYear(year);
  const [row] = await dbAdmin
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId), or(eventInYear(year), eventHasNoYear())))
    .limit(1);
  return row !== undefined;
}
