# Decision: Inbound application replies

## Decision

[ADR-113](../../docs/decisions/113-inbound-application-replies.md) records receiving-body retrieval,
camp-scoped reply routing, atomic conversation/receipt/queue commits and bounded keyed forwarding. A dedicated reply credential is shared by receiving and forwarding without changing the ordinary queued-mail provider; the global key remains a compatibility fallback.

## Related

- [Feature: Communications](../intent/feature-communications.md)
- [Feature: Membership lifecycle](../intent/feature-membership-lifecycle.md)
- [Pattern: Background queue work](../knowledge/patterns/background-queue-work.md)

## Status
- **Updated**: 2026-10-19 (reply-only provider credentials)
- **Created**: 2026-10-16
- **Status**: Accepted
