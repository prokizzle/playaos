# Anti-Pattern: Server Clock As Camp Year

## Description

Deriving the camp year from `new Date().getFullYear()`.

## Why It Breaks

The server clock is not the camp's operating year. Camps plan across a year boundary, the event
sits mid-year, and reporting frequently runs against a prior season. Deployment region and
timezone add further drift.

The failure is quiet: aggregates return zero rows or the wrong season's numbers, and nothing
errors.

## Wrong

```ts
const year = new Date().getFullYear();
const shifts = await getShifts(orgId, year);
```

## Right

```ts
const year = (await getActiveYear(orgId))?.year;
if (!year) throw new ValidationError("No active camp year.");

// or derive it from the data at hand
const year = Number(shiftDate.slice(0, 4));
```

## Related

- [Pattern: Camp Year Derivation](../patterns/camp-year-derivation.md)
- [Feature: Reporting and Audit](../../intent/feature-reporting-and-audit.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
