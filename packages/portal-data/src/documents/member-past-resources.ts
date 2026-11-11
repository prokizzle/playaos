import { dbAdmin } from "@playa-os/db/client";
import { documents, eventParticipations, events, legacyCampYearDetails } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { and, desc, eq, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";

/**
 * Past resources a member may read (playa-0i3qp.11.2.68, ADR-132): annual resources, and the
 * resources of a published or archived event they took part in (a member-visible participation).
 * Draft events and declined or cancelled participations never count. Signing is not widened: an
 * archived event's documents stay unsignable through `documentReadableByMember`.
 *
 * The same predicate serves the Past list (with `bounds`) and the download check (without), so a
 * resource the list shows always downloads and nothing else does.
 */
export interface PastResourceBounds {
  /**
   * The rendered scope's year: only resources placed in an earlier year are past. With a current
   * event, the bound is that event's own placement year instead (see `archiveBoundYear`), and this
   * year is the fallback for an undated event.
   */
  year: number;
  /** The rendered event, whose own resources are current, never past; null on the annual path. */
  currentEventId: string | null;
}

/**
 * The year an event's resource is placed in: the event's comparison year (its legacy camp year, else
 * its start date's year), falling back to the document's own year for an undated event.
 */
function placementYear(
  legacySourceYear: SQL,
  eventStartDate: SQL,
  fallback: SQL = sql`${documents.year}`,
): SQL<number> {
  return sql<number>`coalesce(${legacySourceYear}, cast(extract(year from ${eventStartDate}) as integer), ${fallback})`;
}

/**
 * The year that bounds the Past list. On the annual path it is the rendered year. With a current
 * event it is that event's placement year, by the rule past events are placed with (legacy camp year,
 * else start year), so an event mapped to camp year 2026 but starting in 2027 lists another 2026
 * event as current-year, not past, whether the request named the event or its year. The current
 * documents keep the request's year.
 */
function archiveBoundYear(orgId: string, bounds: PastResourceBounds): SQL {
  if (!bounds.currentEventId) return sql`${bounds.year}`;
  return sql`coalesce((select ${placementYear(sql`cur_lcy.source_year`, sql`cur_ev.start_date`, sql`null`)} from ${events} as cur_ev left join ${legacyCampYearDetails} as cur_lcy on cur_lcy.org_id = cur_ev.org_id and cur_lcy.event_id = cur_ev.id where cur_ev.org_id = ${orgId} and cur_ev.id = ${bounds.currentEventId}), ${bounds.year})`;
}

/**
 * `documents` rows that are a past resource the member may read. Only `documents.*` are column
 * objects; the subquery uses explicit aliases, because the relational query builder re-aliases every
 * column object in `where` to the root table (see `documentReadableByMember`). Callers still filter
 * `orgId`, `isActive` and `publishedAt`.
 */
export function pastResourceReadableByMember(orgId: string, profileId: string, bounds?: PastResourceBounds): SQL {
  const statuses = sql.join(
    MEMBER_VISIBLE_PARTICIPATION_STATUSES.map((status) => sql`${status}`),
    sql`, `,
  );
  const notCurrent = bounds?.currentEventId ? sql` and past_ev.id <> ${bounds.currentEventId}` : sql``;
  const bound = bounds ? archiveBoundYear(orgId, bounds) : undefined;
  const earlier = bound
    ? sql` and ${placementYear(sql`past_lcy.source_year`, sql`past_ev.start_date`)} < ${bound}`
    : sql``;
  const eventResource = sql`exists(select 1 from ${eventParticipations} as past_ep inner join ${events} as past_ev on past_ev.org_id = past_ep.org_id and past_ev.id = past_ep.event_id left join ${legacyCampYearDetails} as past_lcy on past_lcy.org_id = past_ev.org_id and past_lcy.event_id = past_ev.id where past_ep.org_id = ${orgId} and past_ep.event_id = ${documents.eventId} and past_ep.profile_id = ${profileId} and past_ep.status in (${statuses}) and past_ev.status in ('published', 'archived')${notCurrent}${earlier})`;
  const annualResource = bound
    ? and(isNull(documents.eventId), sql`${documents.year} < ${bound}`)
    : isNull(documents.eventId);
  return and(eq(documents.documentType, "resource"), or(annualResource, eventResource)) as SQL;
}

export interface PastResourceRow {
  id: string;
  name: string;
  description: string | null;
  filePath: string | null;
  externalUrl: string | null;
  /** The resource's body for a content-only resource (no file), rendered read-only; null otherwise. */
  content: unknown;
  /** The year the resource is listed under (see `placementYear`). */
  year: number;
  /** The event the resource belongs to; null for an annual resource. Group by it, not by the name. */
  eventId: string | null;
  /** That event's name, a label only: two events of a year may share one. */
  eventName: string | null;
}

/** The member's past resources for a rendered scope, newest year first, annual ones first in a year. */
export async function listMemberPastResources(
  orgId: string,
  profileId: string,
  bounds: PastResourceBounds,
): Promise<PastResourceRow[]> {
  const year = placementYear(sql`${legacyCampYearDetails.sourceYear}`, sql`${events.startDate}`);
  return dbAdmin
    .select({
      id: documents.id,
      name: documents.name,
      description: documents.description,
      filePath: documents.filePath,
      externalUrl: documents.externalUrl,
      content: documents.content,
      year,
      eventId: documents.eventId,
      eventName: events.name,
    })
    .from(documents)
    .leftJoin(events, and(eq(events.orgId, documents.orgId), eq(events.id, documents.eventId)))
    .leftJoin(
      legacyCampYearDetails,
      and(eq(legacyCampYearDetails.orgId, documents.orgId), eq(legacyCampYearDetails.eventId, documents.eventId)),
    )
    .where(
      and(
        eq(documents.orgId, orgId),
        eq(documents.isActive, true),
        isNotNull(documents.publishedAt),
        pastResourceReadableByMember(orgId, profileId, bounds),
      ),
    )
    .orderBy(desc(year), sql`${events.name} asc nulls first`, documents.eventId, documents.name);
}
