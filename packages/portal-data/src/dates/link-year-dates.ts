import { eventInYear, type Tx } from "@playa-os/db";
import { events, importantDates } from "@playa-os/db/schema";
import { and, eq, isNull, ne } from "drizzle-orm";

export interface LinkedYearDates {
  year: number;
  /** The year's owner, or null when the year has none (no event, several, or an archived one). */
  eventId: string | null;
  linked: number;
}

/**
 * Give a year's unlinked important dates to the event that owns the year (playa-0i3qp.11.81).
 *
 * A rollover into a year with no event leaves its dates `event_id IS NULL` (annual). Once an event
 * starts in that year, a year-only request resolves to the event, and the event path finds unlinked
 * dates only through camp-year provenance, which a new event lacks, so the dates vanished from every
 * scoped read. Linking them here keeps every reader correct without widening the scope rule.
 *
 * The rule is the one the dropped rollover_year wrapper used: the year's events by `eventInYear` must
 * be exactly one, and it must not be archived. A year shared by two events stays as it is, so no event takes dates another event
 * of the year might own. Rows are never unlinked.
 *
 * Callers hold the org row FOR NO KEY UPDATE (`lockOrgYearOwnership`), which serializes every writer
 * that decides year ownership, so the owner read here cannot change before commit. The owner is then
 * taken FOR SHARE, held to commit as `assertEventWritable` does, so an archive waits for the link.
 * Then the date rows (UPDATE). That is the date edit's order too: event, then row
 * (event-row-lock-order.md).
 */
export async function linkYearDates(
  tx: Pick<Tx, "select" | "update">,
  orgId: string,
  year: number,
): Promise<LinkedYearDates> {
  const candidates = await tx
    .select({ id: events.id, status: events.status })
    .from(events)
    .where(and(eq(events.orgId, orgId), eventInYear(year)))
    .limit(2);
  const [only] = candidates;
  if (candidates.length !== 1 || !only || only.status === "archived") return { year, eventId: null, linked: 0 };
  const [owner] = await tx
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, only.id), ne(events.status, "archived")))
    .limit(1)
    .for("share");
  if (!owner) return { year, eventId: null, linked: 0 };
  const linked = await tx
    .update(importantDates)
    .set({ eventId: owner.id })
    .where(and(eq(importantDates.orgId, orgId), eq(importantDates.year, year), isNull(importantDates.eventId)))
    .returning({ id: importantDates.id });
  return { year, eventId: owner.id, linked: linked.length };
}
