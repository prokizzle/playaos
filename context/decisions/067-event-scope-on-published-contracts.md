# Decision: Event scope on published contracts

## Decision

[ADR-132](../../docs/decisions/132-event-scope-on-published-contracts.md) adds an explicit event to every event-scoped published operation (`eventId` on `/api/v1` and MCP, `event_id` / `event-id` on embed) while keeping the legacy `year`. One rule, `resolveEventScope` in `@playa-os/portal-data/org/event-scope`, serves REST, embed and MCP. A year-only request's candidates are the legacy provenance mapping plus events whose start date falls in the year, deduplicated by event id. With 0 candidates the request keeps the annual path unchanged, with 1 it uses that event, and with more than 1 it fails with 409 `EVENT_REQUIRED` listing the candidates. An `eventId` must belong to the organization (404) and agree with any `year` sent (400). The annual fallback has explicit retirement criteria: production backfill, a dual-read check, and a deprecation window.

## Related

- [Public API and embeds intent](../intent/feature-public-api-and-embeds.md)
- [Dues and payments intent](../intent/feature-dues-and-payments.md)
- [AI agent access intent](../intent/feature-ai-agent-access.md)
- [Canonical event operations](065-canonical-event-operations.md)
- [Event-scoped dues selection](066-event-scoped-dues-selection.md)
- [API paradigm](010-api-paradigm.md)
- [MCP agent access](011-mcp-agent-access.md)

## Status

- **Created**: 2026-11-03 (Phase: Decision)
- **Status**: Accepted. The shared resolver, error and schema helpers are implemented (`playa-0i3qp.11.3.1`); routes, clients, embed and MCP adopt it in `playa-0i3qp.11.3.2`–`.11.3.13`.
- **Updated**: 2027-01-01. Starting the next camp year makes it active in the same transaction; a year that cannot be activated stays in planning with an `activationBlocker`. New REST action `activate` and `close` option `startNext`. Missing fee tiers are a reminder, not a block. See ADR-132 "starting the next year makes it active".
- **Updated**: 2026-11-12. In the portal a camp year is a member selection (`playa-0i3qp.11.124`): `?year=` on /member/* resolves like the API's member year-only rule, a link for another year shows a notice, and /member/* remembers a selection only after the shell rendered ready under it. Middleware writes the cookie on /admin/* only. See ADR-132 "in the portal, a year is a selection".
- **Updated**: 2026-11-10. Org-level carve-out (`playa-0i3qp.11.69`): the unattributed payments queue at `/admin/payments/unattributed` gates on `requireFinanceOrgCaller()` (admin + `finance` role, no event scope) instead of a rendered event scope. An unattributed payment belongs to no event yet, so an event-scoped gate would hide exactly the rows the queue exists for. Admin event scoping (ADR-128, ADR-132) still governs every event-attributed payments action; `recordManualPayment` and `recordRefund` remain the only callers of `requireFinanceReconciliationScope`.
- **Updated**: 2026-11-08. Dues updates are split (`playa-0i3qp.11.2.47`): on an archived event a new amount or a status back to `pending` is refused; marking succeeded, failed or refunded and the payment method stay reconciliation. See ADR-132 "A dues update is split by what it changes". Updated 2026-11-10 (`playa-0i3qp.11.2.53`): a dues edit no longer marks a record refunded; that is 400 validation, and the `refund` / `link_refund` action records it.
- **Updated**: 2026-11-08. `POST /dues` and embed admin dues create a new charge, so they refuse an archived event (`playa-0i3qp.11.2.46`). This resolves the reconciliation bullet's contradiction with "new charges are not reconciliation"; dues updates stay reconciliation pending `playa-0i3qp.11.2.47`. See ADR-132 "A dues create is a new charge".
- **Updated**: 2026-11-05. The annual ledger functions exclude event rows; year-only dues readers resolve the year first (`playa-0i3qp.29`). See ADR-132 "Annual ledger excludes event rows".
- **Updated**: 2026-11-04. Production cutover (`playa-0i3qp.19`): fallback retirement criterion 1 is met for `wafflecamp` and `brc-pickleball-club`; `demo-camp-ember` (no `camp_years`) is the exception. See ADR-132 "Production cutover 2026-11-04".
- **Updated**: 2026-11-05. MCP tools adopt the rule (`playa-0i3qp.11.3.13`): org-key dues, applications, shifts, documents and shelters tools and the camp packing tools take `eventId`, and return `EVENT_REQUIRED` / `NOT_FOUND` / `VALIDATION` in the `/api/v1` error envelope.
- **Updated**: 2026-11-04. Finance writes and the ADR-129 configuration surfaces adopt the resolver (`playa-0i3qp.11.3.4`); `POST /dues` checks only the collection's scope. See ADR-132 "Finance writes".
