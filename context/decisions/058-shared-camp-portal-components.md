# Decision: Shared camp portal components

## Decision
Extract live camp workflows using public API-shaped data and injected host
actions, preserving existing UI layers and API-owned decisions. The technical
choice lives in [ADR-122](../../docs/decisions/122-shared-camp-portal-components.md);
the [audit](../../docs/plans/shared-camp-portal-parity.md) records scope and evidence.

## Related
- [BRC administration](../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md) — guarded camp operations and current saved state.
- [BRC member portal adoption](../../apps/brc-pickleball-club/context/intent/feature-member-portal.md) — verified self-service and safe directory boundaries; staged acceptance remains separate.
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

## Admin extraction boundary

Shared `/admin` client exports compose controlled roster/queue presentation and
existing action/annotation primitives. Shared activity accepts explicit host
projections. API-owned advisory capabilities never replace canonical mutation
checks; acknowledged writes lock further writes until reconciliation succeeds.
W roster/queue and application activity adoption are bounded source changes;
BRC admin adoption and cross-consumer acceptance remain pending.

- [Membership lifecycle](../intent/feature-membership-lifecycle.md)
- [W application vetting](../../apps/wafflecamp/context/intent/feature-applications-vetting.md)
- [W admin dashboard](../../apps/wafflecamp/context/intent/feature-admin-dashboard.md)

- [Canonical reconciliation pattern](../knowledge/patterns/camp-consumer-isolation.md#canonical-reconciliation-after-admin-writes)
  records the load-bearing write/read mutex and superseded-read rules.

## Status
- **Created**: 2026-10-23 (Phase: Intent)
- **Status**: Accepted boundary; document, dashboard, profile and shift extraction tracked by `playa-3nz`.
