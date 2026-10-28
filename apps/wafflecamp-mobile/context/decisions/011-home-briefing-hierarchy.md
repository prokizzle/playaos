# Decision: Home briefing hierarchy

## Context
Repeated illustrated feed cards make Home longer than its briefing purpose requires.

## Decision
Use one illustrated known next action, compact remaining preparation and unavailable rows, a separate
commitment section, compact resources, and expandable completed tasks. Preserve existing requirement
rules and configured dates. [ADR 0013](../../docs/adr/0013-home-briefing-hierarchy.md) records the approach.

## Rationale
Prioritization improves scanning without implying a new readiness policy or hiding recovery.

## Alternatives Considered
A universal readiness percentage is deferred. Removing completed destinations reduces discoverability.

## Outcomes
Local implementation and verification are recorded in the changelog; no deployment implied.

## Related
- [Decision: Upcoming camp dates](012-home-upcoming-camp-dates.md)
- [Feature: Readiness and member home](../intent/feature-readiness-and-home.md)
- [Home plan](../../docs/plans/2026-10-11-member-home-purpose-and-dashboard-plan.md)

## Status
- **Created:** 2026-10-11 (Phase: Build)
- **Status:** Accepted
