# Decision: Mobile notification inbox

## Context
Individual mobile message reads need a contract separate from the existing whole-inbox timestamp.

## Decision
[ADR 107](../../docs/decisions/107-mobile-notification-inbox.md) adds a recipient-bound sent-message
inbox and explicit-ID read receipts. The existing portal high-water mark also contributes read state;
selective acknowledgement never advances it. Receipt storage is server-only and tenant-scoped.

## Rationale
Preserve selective reads, avoid new-message races and exclude operational log metadata.

## Alternatives Considered
Whole-inbox acknowledgement and device-local receipts do not preserve existing mobile behavior.

## Outcomes

Inbox links follow the portal same-site absolute-path validation; unsafe links are omitted.

Receipt foreign keys have independent profile and notification indexes for cascade checks, mirrored in Drizzle. The new table declaration is regenerated from local Supabase.

Production receipt migration was applied and verified on 2026-10-11 as recorded in ADR-107 and the changelog. API deployment, companion and mobile adoption remain pending.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Communications](../intent/feature-communications.md)
- [Feature: Public API](../intent/feature-public-api-and-embeds.md)

## Status
- **Created:** 2026-10-10 (Phase: Build)
- **Status:** Accepted
