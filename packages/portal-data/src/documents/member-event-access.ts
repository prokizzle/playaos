import { documents, eventParticipations, events } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { isNull, or, type SQL, sql } from "drizzle-orm";

/**
 * A member reads an annual document, or an event document only for a published event they take part
 * in (ADR-128/132). Draft events stay admin-only, and declined or cancelled participations count as
 * none. Keeps the download and signing helpers consistent with the member document page.
 *
 * The subquery names its inner tables with explicit SQL aliases rather than Drizzle column objects:
 * the relational query builder (`db.query.documents.findFirst`) re-aliases every column object in
 * `where` to the root table, which would turn `event_participations.profile_id` into
 * `documents.profile_id`. Only `documents.eventId` is a column object, and it must map to the root.
 */
export function documentReadableByMember(orgId: string, profileId: string): SQL {
  const statuses = sql.join(
    MEMBER_VISIBLE_PARTICIPATION_STATUSES.map((status) => sql`${status}`),
    sql`, `,
  );
  return or(
    isNull(documents.eventId),
    sql`exists(select 1 from ${eventParticipations} as member_ep inner join ${events} as member_ev on member_ev.id = member_ep.event_id and member_ev.org_id = member_ep.org_id where member_ep.org_id = ${orgId} and member_ep.event_id = ${documents.eventId} and member_ep.profile_id = ${profileId} and member_ep.status in (${statuses}) and member_ev.status = 'published')`,
  ) as SQL;
}
