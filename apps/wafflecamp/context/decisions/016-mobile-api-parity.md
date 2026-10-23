# Decision: Remaining authenticated mobile reads and packing writes

## Context
WAF-380 replaces remaining native domain database reads with authenticated APIs. Existing packing responses
carry opaque item IDs and server year, but delayed writes lack account/backend/year binding.

## Decision
Expose bearer-only pay-dues and directory options aggregates. Keep identity server-derived and preserve
legacy query scoping. Packing reads advertise versioned write context; new clients send that complete context
for every write. Preserve older unversioned payloads. Reject stale account/backend/year contexts before writes.
Canonical status writes pass the captured year explicitly through the existing SDK contract. Personal items
are account-global; their add/delete operations preserve that established scope. Canonical reads use validated self-only REST aggregates without legacy fallback.

Dues tier writes accept an optional expected legacy user ID so switching accounts between initiating a
selection and acquiring its bearer token cannot write the new account. Older unbound requests remain valid.

Legacy directory options use a narrowly scoped service-client assignment join after bearer authentication:
`shelters_read` is owner-only, so the member RLS client hides confirmed non-owner assignments when filtering
the joined shelter year. This read selects only shelter ID/year and filters authenticated user, confirmed
status and server year. Shift type names still use the member client. No RLS policy is broadened. Scholarship
reads are scoped to authenticated member and server year. Malformed packing delete JSON returns 400.

## Rationale
Offline queues must never retarget saved edits to another account, backend or annual list. Member reads must
not require administrative permissions or invent finance state.

## Alternatives Considered
A GET-year precheck without an explicit status-write year races a year change. Reading admin finance/type listings expands privilege.
Keeping native database reads would retain the migration dependency.

## Outcomes
Implemented with 7,633 passing tests across 549 files, full-source Biome (1,724 files), TypeScript and a
production Next.js build. Bound packing writes reject changed account/backend/year, propagate the captured
canonical status year, and retain nonexistent legacy custom-item edits as errors. Dues selections reject
account switches and fail closed on unreadable transport eligibility. Existing shelter deletion already
provides authenticated ownership checks and needed no adapter change.

No production environment, database or backend changes. Canonical directory options require the companion
PlayaOS self-route deployment before use; native auth activation and installed-device acceptance remain
separate cutover gates. Canonical dues intentionally retains the established website handoff. Review regressions cover a confirmed
non-owner shelter hidden by member RLS, wrong-year scholarship assignments, and malformed packing delete
JSON in both backends. Full tests, source lint and the final production build passed after the review batch.
Canonical webhook page/delegation tests now mock unused legacy replay handlers with the existing throwing
legacy guard, avoiding their email/payment/push import graph without changing actual canonical actions.
The affected canonical and real legacy webhook suites passed 175 tests; no timeouts or retries changed.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Dues and payments](../intent/feature-dues-payments.md)
- [Feature: Shelter assignments](../intent/feature-shelter-assignments.md)

## Status
- **Created:** 2026-10-12 (Phase: Build)
- **Status:** Accepted
- **Note:** Implements the authorized WAF-380 parity scope.
