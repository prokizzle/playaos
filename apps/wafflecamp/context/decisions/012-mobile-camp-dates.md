# Decision: Mobile camp dates

## Context
The native camp information screen still reads legacy dates directly. Dashboard adoption also needs
visible dates from the canonical organization rather than a device-selected annual target.

## Decision
Expose bearer-authenticated GET `/api/member/important-dates`. Canonical reads pin the facade to
PlayaOS, obtain the organization's active camp year, then list visible dates for that year. Legacy
reads retain the calendar year and bearer-bound visible-date query. Return `{ year, dates }` with
camelCase fields and no hidden dates. Authentication and read errors never trigger fallback.

## Rationale
The canonical organization owns its operating year. A dedicated read avoids reusing private admin
listing behavior or requiring legacy database access after native authentication activation.

## Alternatives Considered
Device-year selection can disagree with the organization. Admin date listing exposes hidden rows.
Historical alternatives for the original native query were not documented.

## Outcomes
Verification is recorded in the changelog. Deploy the companion before the native consumer. This
step does not activate native OAuth or replace the remaining dashboard aggregate or packing writes.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Auth and access](../intent/feature-auth-access.md)
- [API reference](../../docs/api/README.md)

## Status
- **Created:** 2026-10-10 (Phase: Build)
- **Status:** Accepted
