# ADR-106: Explicit member-safe directory mode

Date: 2026-10-10
Status: Accepted

## Context

Mobile needs campmate search, attendance/nearby filters and details. The general members list
searches email and returns extra fields to administrators; the full detail endpoint is self/admin
only. Fetching every member to filter locally creates incorrect page totals and unnecessary work.

## Decision

Add `directory=true` to GET `/members`. Require a verified member and force directory roles
(member/admin), exclude test accounts, use name/ID ordering and a fixed display-safe projection
for every caller. In this mode `q` searches name/playa name only; `homeCity` is a literal
case-insensitive substring. Optional `id`, `shelterId` and `shiftTypeId` filters are scoped to the
organization before list/count pagination. Shift membership refers to active-year shift types.
Attendance uses the organization's active year. General admin list semantics remain unchanged.

Use `id` with the same directory projection for campmate details, returning an empty page for
missing/ineligible/cross-org IDs. Never call the privileged profile endpoint for directory details.
Directory history includes only annual rows confirmed `attending`, unlike the general admin list
which retains all annual-row years. Directory enrichment skips shelter/admin context.
Exclude email, phone, emergency/contact credentials and administrative fields; gate socials on
explicit opt-in. No schema changes or authentication activation are included.

The companion adapter preserves its abbreviated member-name convention and normalizes only
legacy storage URLs. Mobile caches use new account/host-scoped keys; API failures never retry
legacy storage. Server deployment must precede mobile release.

## Alternatives

- Reuse private profile details: would over-fetch or deny ordinary campmate views.
- Filter the full directory in the client: incorrect pagination and expensive transfers.
- Widen general list search/projection: changes existing admin consumers and creates an email oracle.

## Validation

Cover safe projection even for admins, opt-out socials, required member token, shared list/count
predicates, literal search, organization-scoped filters, active-year selection, paging and empty IDs.
Companion/native regression tests cover errors without fallback and backend-owned photo origins.

## Related

- [Decision index](../../context/decisions/047-mobile-directory.md)
- [Public API](../../context/intent/feature-public-api-and-embeds.md)
- [Directory](../../context/intent/feature-marketplace-and-directory.md)
