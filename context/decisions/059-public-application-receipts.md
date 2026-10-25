# Decision: Public application receipts and reconciliation

## Decision

External application submissions preserve uncollected values as unknown and use
optional org-scoped immutable receipt keys. Canonical acceptance precedes optional
delivery. Historical reconciliation preserves ambiguity and never replays live
submission side effects. The technical choice is recorded in
[ADR-123](../../docs/decisions/123-brc-application-receipts-and-reconciliation.md).

## Related
- [Attached form data](../knowledge/anti-patterns/bounded-message-with-attached-form-data.md)
- [Action reset and retry answers](../knowledge/anti-patterns/action-reset-discards-retry-answers.md)
- [BRC public applications](../../apps/brc-pickleball-club/context/intent/feature-public-applications.md)
- [Fabricated answers](../knowledge/anti-patterns/fabricated-application-answers.md)
- [Membership lifecycle](../intent/feature-membership-lifecycle.md)
- [Public API](../intent/feature-public-api-and-embeds.md)
- [Camp websites](../intent/feature-camp-websites.md)
- [Communications](../intent/feature-communications.md)
- [Consumer isolation](../knowledge/patterns/camp-consumer-isolation.md)

## Status
- **Created**: 2026-10-25
- **Status**: Accepted
