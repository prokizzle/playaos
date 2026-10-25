# Feature: BRC administration

## What

Club administrators review applications, manage the camp roster and dues,
inspect shifts and activity, maintain camp settings, and use existing messaging
and interview tools. The club keeps its branding and administrative addresses.

## Why

Organizers need trustworthy operational information and safe changes without
switching identities, exposing another camp's records, or confusing unavailable
services with an empty camp.

## Acceptance criteria

- Only verified club administrators can read private administration or change it;
  each submitted operation checks permission independently.
- Camp records belong to the acting administrator's camp, and annual information
  uses the configured season rather than the server's calendar.
- Application decisions, notes, tags, scores and history use current saved data.
  Conflicting operations stay locked until an authoritative read is accepted.
- A failed read remains unavailable; it never means no applicants, no members,
  zero dues, or an unconfigured service.
- Financial amounts and shift capacity retain unknown values and distinguish
  canceled or queued signups from occupied places.
- Partially delivered announcements show a receipt and do not offer a blind
  resend to recipients who may already have received the message.
- Scheduling uses the verified organizer and actual configured booking links.
  Missing calendar or provider prerequisites remain visible without activation.
- Stored calendar sync can be disconnected during calendar-list or OAuth-token
  failures. OAuth authorization alone does not mean calendar sync is enabled.
- Existing availability outside the write contract's supported timezone or
  minute precision remains read-only; saving never silently shifts booking times. Provider campaign IDs
  accept numeric strings without treating malformed data as an empty list.
- Existing public application and booking behavior, messages, collection routes
  and camp identity remain intact. Data reconciliation and deployment acceptance
  remain separately controlled.

## Related
- [Retained canonical retry](../../../../context/knowledge/anti-patterns/canonical-retry-via-server-page-refresh.md)
- [Canonical manual payment](../../../../context/knowledge/anti-patterns/manual-payment-via-pending-record.md)
- [Dues and payments](../../../../context/intent/feature-dues-and-payments.md)
- [Public API and embeds](../../../../context/intent/feature-public-api-and-embeds.md)

- [BRC identity](../../../../context/decisions/047-brc-api-identity.md)
- [Shared portal components](../../../../context/decisions/058-shared-camp-portal-components.md)
- [Consumer isolation](../../../../context/knowledge/patterns/camp-consumer-isolation.md)
- [Camp websites](../../../../context/intent/feature-camp-websites.md)
- [Membership](../../../../context/intent/feature-membership-lifecycle.md)
- [Reporting and audit](../../../../context/intent/feature-reporting-and-audit.md)
- [Communications](../../../../context/intent/feature-communications.md)

## Status
- **Created**: 2026-10-24
- **Status**: Build; authenticated staged acceptance and release remain separate.
