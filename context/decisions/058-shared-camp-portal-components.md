# Decision: Shared camp portal components

## Decision
Extract live camp workflows using public API-shaped data and injected host
actions, preserving existing UI layers and API-owned decisions. The technical
choice lives in [ADR-122](../../docs/decisions/122-shared-camp-portal-components.md);
the [audit](../../docs/plans/shared-camp-portal-parity.md) records scope and evidence.

## Related
- [BRC member dues](../../apps/brc-pickleball-club/context/intent/feature-member-dues.md)
- [Unavailable payments are not zero](../knowledge/anti-patterns/payment-unavailability-as-zero.md)
- [Dues and payments](../intent/feature-dues-and-payments.md)
- [Shifts and labor](../intent/feature-shifts-and-labor.md)
- [BRC member shifts](../../apps/brc-pickleball-club/context/intent/feature-member-shifts.md)
- [Self-signup transport](../knowledge/anti-patterns/self-signup-via-admin-assignment.md)
- [Occupied capacity](../knowledge/anti-patterns/queued-signups-as-filled-slots.md)
- [Communications](../intent/feature-communications.md)
- [Camp websites](../intent/feature-camp-websites.md)
- [Public API and embeds](../intent/feature-public-api-and-embeds.md)
- [Consumer isolation](../knowledge/patterns/camp-consumer-isolation.md)
- [Three-tier UI](../knowledge/patterns/ui-kit-three-tier.md)

## Status
- **Created**: 2026-10-23 (Phase: Intent)
- **Status**: Accepted boundary; document, dashboard, profile and shift extraction tracked by `playa-3nz`.
