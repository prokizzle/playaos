# Decision: Home status availability and refresh

## Context
The Home audit found failed document/dues reads shown as successful or zero, independently valid
content hidden by profile errors, and a refresh that did not cover all displayed data sources.

## Decision
[ADR 0012](../../docs/adr/0012-home-status-and-refresh.md) records this first corrective slice.
Home/readiness use a shared availability guard before trusting dashboard section status. Absent,
failed, or unrecognized persisted Set metadata requires refresh; zero counts are not success
without a known read. Independent content/resources remain available. Refetch dashboard/profile
and dates/inbox with all-settlement handling. The timestamp labels only the preparation snapshot.
Use configured upcoming Burn Week dates only. Wire shift/camp-info actions to relevant destinations.

## Rationale
Unknown and complete are different states. A small correctness slice establishes trust before
changing hierarchy or readiness policy, preserving current assets and requirement rules.

## Alternatives Considered
Whole-screen gating discards usable information. Defaulting failures to empty data produces false
success. A new universal readiness denominator is deferred until camp requirements are resolved.

## Outcomes
Home/readiness now show unavailable states and recovery. Feed navigation and refresh are wired;
missing/past/invalid countdown targets stay unavailable. Tests and device limits are recorded in
the changelog. Phase-aware hierarchy and backend aggregate migration remain later work.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Readiness and member home](../intent/feature-readiness-and-home.md)
- [Pattern: Query options and targeted invalidation](../knowledge/patterns/query-options-and-invalidation.md)
- [Proposed Home plan](../../docs/plans/2026-10-11-member-home-purpose-and-dashboard-plan.md)

## Status
- **Created:** 2026-10-11 (Phase: Build)
- **Status:** Accepted
- **Note:** Authorized first slice of the proposed Home plan; not device/deployment evidence.
