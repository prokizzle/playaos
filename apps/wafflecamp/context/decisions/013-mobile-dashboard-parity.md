# Decision: Mobile dashboard parity foundation

## Context
The legacy dashboard API counted all required documents without subtracting signatures, omitted base-dues
status and annual attendance, and silently converted section errors into empty successful states.
Canonical parity now uses ADR-108 self-only aggregate; earlier rejection was a temporary migration gate.

## Decision
Fix the legacy bearer-bound aggregate before mobile adoption. Use annual signable active documents minus
completed member signatures; existing dues-status helper; annual attendance response; and JSON
`failedSections` names. Preserve nullable payment amounts and never infer a zero balance from missing data.
Accept a validated `dateFrom` calendar cutoff for future device-local callers. Profile errors fail the request;
other PostgREST errors mark their section unavailable. Canonical mode uses a validated server-only REST bridge to ADR-108 `/members/me/mobile-dashboard`.
Member/org identity is verified before dispatch; no recipient/year inputs or org-only client. Preserve upstream
rejections and reject malformed successful responses. Server key stays off the native bundle. No legacy fallback.

## Rationale
Home's unknown-state safeguards require a trustworthy contract, not an endpoint swap with different semantics.

## Alternatives Considered
Adopting the old endpoint would regress signatures and availability. Reading privileged finance listings
for members or fabricating canonical balances is rejected. The self-only aggregate reuses scoped canonical queries without expanding financial privileges.

## Outcomes
Canonical adapter and native adoption are implemented locally. Full companion run passed 7,580 tests
and found one obsolete dashboard-rejection assertion; the corrected guard and dashboard suites then
passed all 41 tests. Types, full-source lint, production build and changed-document links pass.
Deployments and installed-device acceptance remain pending.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Dues and payments](../intent/feature-dues-payments.md)

## Status
- **Created:** 2026-10-11 (Phase: Build)
- **Status:** Accepted
