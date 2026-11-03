# Decision: Event-scoped dues selection and provider attribution

## Decision

[ADR-129](../../docs/decisions/129-event-scoped-dues-selection-and-provider-attribution.md) defines dues tier selection as one normalized preference per organization, event, and profile. Composite foreign keys bind it to same-event participation and the fee tier owned by that event. Provider transactions remain organization-wide; campaign/item mappings attribute individual dues and ticket lines to events. Annual dues remain explicit legacy contracts, and year never infers event identity. Event commitment and add-on selections may reference the event's own or a reusable organization definition; triggers enforce that parent rule because a composite FK cannot express the OR.

## Related

- [Dues and payments intent](../intent/feature-dues-and-payments.md)
- [Canonical event operations](065-canonical-event-operations.md)
- [ADR-128: Canonical organization events](../../docs/decisions/128-canonical-organization-events-and-participation.md)
- [Browser-session RLS](015-browser-session-rls.md)
- [RLS dual-client pattern](../knowledge/patterns/rls-dual-client.md)
