# Pattern: Camp Year Derivation

## Description

The operating context of a read or write is the request's event scope. When a path still needs a
year, that year comes from the scope or from camp data. It never comes from the server clock or
from "the active year".

## When to Use

Any query, aggregate or write scoped to a camp's operating period: dues, shifts, arrival dates,
headcounts, reports.

## Pattern

1. Take the scope the request resolved (`resolveEventScope`, `getRequestEventContext`, or the
   rendered scope token a Server Action re-authorizes). It is `{ eventId }` for an event and
   `{ year }` only for an annual-only path ([ADR-132](../../../docs/decisions/132-event-scope-on-published-contracts.md)).
2. A year the data already carries is derived from that data, for example
   `Number(shiftDate.slice(0, 4))` or `mainEventYear(tx, orgId, eventId)`.
3. Never `new Date().getFullYear()`, and never `getActiveYear(orgId)` as a default.
   `getActiveYear` / `getPlanningYear` answer camp-year *lifecycle* questions (which year is
   open for planning or import). They do not choose the operating context of a read or write.

When the request has no scope and the operation needs one, fail explicitly rather than guessing.

## Example

```ts
// packages/portal-data/src/queries/member-groups-edit.ts
// The caller passes the request's scope; the shared writer handles { eventId } and { year } alike.
await writeTravelDates(tx, { orgId, profileId: targetProfileId, scope: input.scope }, campYearUpdate);
```

## Files Using This Pattern

- `packages/portal-data/src/participation/write.ts`: `writeParticipation` takes a `ParticipationScope`; `mainEventYear` derives the year from an event
- `packages/portal-data/src/settings/camp-year-lifecycle-reads.ts`: `getActiveYear` / `getPlanningYear` / `hasNoCampYears`, lifecycle reads only (playa-0i3qp.11.5.8)
- `packages/portal-data/src/queries/camp-years.ts`: `getYearsAttended` (annual history)
- `scripts/lib/active-year-readers.ts`: the ratchet of remaining active-year readers, each with its reason

## Event migration boundary

[ADR-128](../../../docs/decisions/128-canonical-organization-events-and-participation.md) makes events and event participation the operational identity. [ADR-132](../../../docs/decisions/132-event-scope-on-published-contracts.md) keeps `camp_years` / `member_camp_years` only as an **annual compatibility mirror** that the shared writer derives from the year's **main event**. Do not derive an event ID from a date, a year or an org default. `docs/plans/canonical-event-consumer-inventory.tsv` records every remaining annual reader and why it is allowed. See the [decision index](../../decisions/065-canonical-event-operations.md).

## Related

- [Feature: Event Operations](../../intent/feature-event-operations.md)
- [Feature: Reporting and Audit](../../intent/feature-reporting-and-audit.md)
- [Feature: Shifts and Labor](../../intent/feature-shifts-and-labor.md)
- [Anti-Pattern: Server Clock As Camp Year](../anti-patterns/server-clock-as-camp-year.md)
- ADR: [050](../../../docs/decisions/050-camp-year-timezone-dashboard-aggregates.md), [128](../../../docs/decisions/128-canonical-organization-events-and-participation.md), [132](../../../docs/decisions/132-event-scope-on-published-contracts.md)

## Status
- **Created**: 2026-07-29
- **Updated**: 2026-11-11 (playa-0i3qp.11.5.11: event scope is the authority; active year is lifecycle-only)
- **Status**: Active
