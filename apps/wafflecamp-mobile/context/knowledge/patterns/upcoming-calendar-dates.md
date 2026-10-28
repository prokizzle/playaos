# Pattern: Upcoming calendar dates

## Description
Select a small chronological preview from configured visible date-only camp events.

## When to Use
A briefing needs upcoming milestones while Plan remains the full calendar. Do not infer camp phases.

## Pattern
Compare ISO calendar keys with the member's local day. Validate by parsing at local noon and checking
that the resulting local key matches; this rejects impossible dates that JavaScript normalizes.
Include today, use deterministic tie breakers, and limit after sorting. The API owns the active camp year.

## Example
From [home-dates.ts](../../../lib/home-dates.ts):

```ts
/** Preview only real visible calendar dates; the API owns the selected camp year. */
export function upcomingCampDates(
  dates: CampDate[] | undefined,
  today = localDateKey(),
): CampDate[] {
  return [...(dates ?? [])]
    .filter((row) => {
      if (!row.is_visible || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || row.date < today)
        return false;
      const parsed = new Date(`${row.date}T12:00:00`);
      return !Number.isNaN(parsed.getTime()) && localDateKey(parsed) === row.date;
    })
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
    )
    .slice(0, 2);
}
```

## Files Using This Pattern
- [Home](../../../components/member/scenes/home-scene.tsx) — compact camp-date preview, local-noon display, Plan navigation.
- [Selection tests](../../../__tests__/lib/home-dates.test.ts) — rollover, visibility, ordering, and local-day boundaries.

## Related
- [Decision: Upcoming camp dates](../../decisions/012-home-upcoming-camp-dates.md)
- [Feature: Readiness and member home](../../intent/feature-readiness-and-home.md)

## Status
- **Created:** 2026-10-11
- **Status:** Active
