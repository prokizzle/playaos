# Decision: Canonical organization events and participation

## Decision

[ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md) defines the approved target: an enduring tenant owns multiple events and tenant-local people; participation connects a person to an event. Existing shared workflows migrate to canonical event identity. A public festival edition is optional reference context and never an authorization parent. Camps at regionals and nonprofit events use the same model.

The initial source expansion adds org-owned event and phase tables, configuration/lifecycle contracts, admin metadata SELECT policies and revoked browser writes. The remaining decision requires historical backfill, explicit ambiguous-contract handling and coordinated consumer cutover. It does not claim those migrations or user-facing behavior have shipped.

## Related

- [Composite FK pull ordering](../knowledge/anti-patterns/trusting-pulled-composite-fk-order.md)

- [Event operations intent](../intent/feature-event-operations.md)
- [Membership lifecycle](../intent/feature-membership-lifecycle.md)
- [Multi-tenancy model](003-multi-tenancy-model.md)
- [Browser-session RLS](015-browser-session-rls.md)
- [Legacy camp-year pattern](../knowledge/patterns/camp-year-derivation.md)
- [Domain logic pattern](../knowledge/patterns/domain-logic-in-portal-data.md)
- [Migration inventory](../../docs/plans/canonical-event-migration-inventory.md)
- [Demo specification](../../docs/plans/canonical-event-demo-spec.md)

## Status

- **Created**: 2026-10-28 (Phase: Intent)
- **Status**: Accepted direction; implementation pending
- **Note**: Owner approved schema-first delivery in Beads `playa-0i3qp`. Existing runtime behavior remains until migration/cutover.
