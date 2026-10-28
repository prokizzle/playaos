# Decision: Upcoming camp dates on Home

## Context
A countdown alone omits preparation milestones. Existing visible camp dates lack authoritative phase boundaries.

## Decision
Use the existing dates query for two validated visible upcoming calendar dates, including today in local time.
Keep personal commitments first and open Plan from each row. When no Burn target is configured,
the hero uses a neutral camp horizon label and identifies the unconfirmed Burn date specifically. Preserve cached content with refresh recovery.
Do not infer phases. [ADR 0014](../../docs/adr/0014-home-upcoming-camp-dates.md) records this approach.

## Rationale
A bounded chronological preview supports planning without replacing the calendar or inventing camp policy.

## Alternatives Considered
All dates would make Home long. Event names and start dates alone cannot establish camp phases.

## Outcomes
See the changelog for local validation; phase priorities remain deferred.

## Related
- [Feature: Readiness and member home](../intent/feature-readiness-and-home.md)
- [Pattern: Upcoming calendar dates](../knowledge/patterns/upcoming-calendar-dates.md)
- [Decision: Home briefing hierarchy](011-home-briefing-hierarchy.md)

## Status
- **Created:** 2026-10-11 (Phase: Build)
- **Status:** Accepted
