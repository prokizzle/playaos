import { bikeRentals } from "@playa-os/db/schema";
import { type SQL, sql } from "drizzle-orm";

/**
 * The rendered scope a rental read is for (ADR-132). Structural so this package never imports
 * the portal's `RenderableEventScope`; that type satisfies it.
 */
export type BikeRentalScope = { kind: "event"; event: { id: string } } | { kind: "annual"; year: number };

/**
 * The bike rentals that belong to a rendered scope (ADR-132). Callers still filter `orgId` on the
 * rental itself; this only picks the event or the year.
 *
 * - Event: rentals keyed to the event, plus legacy event-less rentals from the camp year the event
 *   was migrated from (ADR-128 provenance, `legacy_camp_year_details`). The provenance lookup is
 *   scoped to the org and the event, so another event's year never leaks in.
 * - Annual (the year has no event): event-less rentals of that year only.
 *
 * The subquery's columns are raw text on purpose: a relational `findFirst` re-aliases every drizzle
 * column in its WHERE to the root table, which would point `legacy_camp_year_details` columns at
 * `bike_rentals`.
 */
export function bikeRentalScopeCondition(orgId: string, scope: BikeRentalScope): SQL {
  if (scope.kind === "annual") {
    return sql`(${bikeRentals.eventId} is null and ${bikeRentals.year} = ${scope.year})`;
  }
  const eventId = scope.event.id;
  return sql`(${bikeRentals.eventId} = ${eventId} or (${bikeRentals.eventId} is null and exists (
    select 1 from legacy_camp_year_details lcy
    where lcy.org_id = ${orgId} and lcy.event_id = ${eventId} and lcy.source_year = ${bikeRentals.year}
  )))`;
}
