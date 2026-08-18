# Decision: Camp services are org-scoped

## Context

Configurable camp services (Kitchen as one instance of a camp-defined service) were scaffolded in settings UI and Drizzle without a real table.

## Decision

`camp_services` is an org-scoped tenant table with SELECT-only RLS. Optional links from shift types, inventory, and tasks use a composite `(org_id, service_id)` foreign key. Capability flags filter pickers; they do not create new admin routes. See [ADR-079](../../docs/decisions/079-camp-services-org-scoped.md).

## Related

- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)
- [Feature: Shifts and Labor](../intent/feature-shifts-and-labor.md)
- [Pattern: Org-Scoped Query](../knowledge/patterns/org-scoped-query.md)
- [ADR-079](../../docs/decisions/079-camp-services-org-scoped.md)

## Status
- **Created**: 2026-08-18 (Phase: Build)
- **Status**: Accepted
