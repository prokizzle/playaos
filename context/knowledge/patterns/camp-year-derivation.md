# Pattern: Camp Year Derivation

## Description

The operating year comes from camp data, never from the server clock.

## When to Use

Any query, aggregate, or write scoped to a camp year — dues, shifts, arrival dates, headcounts,
reports.

## Pattern

Resolve the year via `getActiveYear(orgId)`, or derive it from the data at hand (for example
`Number(shiftDate.slice(0, 4))`). Never `new Date().getFullYear()`.

When no active year exists and the operation needs one, fail explicitly rather than guessing.

## Example

```ts
// packages/portal-data/src/queries/member-groups-edit.ts
// Year from camp data, not the server clock (the camp's operating year can differ).
campYear = input.year ?? (await getActiveYear(orgId))?.year;
if (!campYear) throw new ValidationError("No active camp year — arrival/departure can't be set yet.");
```

## Files Using This Pattern

- `packages/portal-data/src/settings/camp-year-lifecycle-reads.ts` — `getActiveYear` / `getPlanningYear` / `hasNoCampYears` (playa-0i3qp.11.5.8; the clock-falling `getActiveCampYear` is gone)
- `packages/portal-data/src/queries/camp-years.ts` — `getYearsAttended` (annual history; the per-year helpers were deleted in playa-0i3qp.11.5.9)
- Admin reporting and dashboard aggregates
- `apps/portal/src/app/admin/tasks/{page,actions}.ts` — list filter + createTask (PLA-1150)

## Event migration boundary

[ADR-128](../../../docs/decisions/128-canonical-organization-events-and-participation.md) replaces annual operational identity for migrated paths. This pattern still describes existing annual consumers until cutover. New event-domain operations require explicit event context; do not derive an event ID from a date/year or an org default. See the [decision index](../../decisions/065-canonical-event-operations.md).

## Related

- [Feature: Reporting and Audit](../../intent/feature-reporting-and-audit.md)
- [Feature: Shifts and Labor](../../intent/feature-shifts-and-labor.md)
- [Anti-Pattern: Server Clock As Camp Year](../anti-patterns/server-clock-as-camp-year.md)
- ADR: [050](../../../docs/decisions/050-camp-year-timezone-dashboard-aggregates.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
