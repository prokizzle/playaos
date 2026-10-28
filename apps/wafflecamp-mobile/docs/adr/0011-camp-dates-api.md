# ADR 0011: Camp dates through the member API

Date: 2026-10-10
Status: accepted

## Context
The camp information screen still queries legacy dates directly. The canonical camp may operate
in a different year from the device clock. This read is also a prerequisite for dashboard adoption.

## Decision
Use GET `/api/member/important-dates`. The companion chooses the active canonical year (calendar
year on legacy) and returns visible, ordered dates. Preserve nullable descriptions and the screen's
snake_case `is_visible` field as true because the member endpoint exposes only visible rows.
Use a new account/API-host cache key; do not hydrate legacy device-year results. Propagate errors
without direct-storage fallback. No offline writes or native authentication activation are added.

## Alternatives
Device-year reads can hide the active camp's dates. Admin listing exposes hidden dates. Remaining
legacy dashboard aggregation is not switched until its other contracts are ready.

## Verification
Verify year selection at the companion, visible filtering, nullable mapping, cache/account/host
isolation, authentication and upstream errors, full tests/coverage, types, lint and iOS export.
Deploy the companion endpoint before shipping this native consumer; device acceptance remains separate.

## Related
- [Backend boundary](../../context/decisions/002-auth-and-backend-boundaries.md)
- [Migration ledger](../migrations/playaos-mobile.md)
