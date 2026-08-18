# ADR-079: Camp services are org-scoped capability bundles

**Status**: Accepted
**Date**: 2026-08-18
**Context**: `/admin/settings/services` described configurable camp services (Kitchen, Bike Fleet, Ice) but `camp_services` was never migrated. The settings page swallowed the missing relation as an empty list.

## Decision

Create `camp_services` as a **tenant table**: `org_id uuid NOT NULL`, `UNIQUE (org_id, slug)`, SELECT-only RLS (`org_id = current_org_id()`), writes through `dbAdmin`. Optional `service_id` on `shift_types`, `inventory_items`, and `tasks` uses a **composite FK** `(org_id, service_id) → camp_services (org_id, id)` with `ON DELETE SET NULL (service_id)` (Postgres 15+ column list — a bare `SET NULL` would also null `org_id`), so a service cannot be linked across orgs (PLA-1021).

`has_shifts` / `has_inventory` / `has_planning` / `has_tasks` and `nav_label` filter which services appear in existing link pickers. They do **not** spawn new admin routes. Kitchen and other first-class pages stay hardcoded.

There are no global (null-org) default services.

## Rationale (or "Why X over Y")

The settings copy already promised per-camp services. A global catalog would share slugs across tenants (PLA-1024) and is not needed — each camp names its own Kitchen / Ice / Bike Fleet. SELECT-only RLS matches `shift_types` and ADR-013/076: browser roles read; mutations go through privileged server actions.

## Consequences

### Good
- Operations admins can create services and assign them to shift types.
- A missing table fails the query instead of looking like “no services configured.”
- Cross-tenant `service_id` writes are rejected at the schema, not only in application filters.

### Bad
- Inventory and task UIs do not yet expose the new `service_id` column; the FK is in place for those pages to grow into.
- `has_*` flags do not add sidebar items, so “Bike Fleet” does not become its own admin section without a later route.

## What we considered and rejected

- **Remove the phantom UI** — legitimate, but the product still wants configurable services; the settings page and shift-type badge were already written for it.
- **Nullable `org_id` for global defaults** — rejected; camps do not share a platform-wide service catalog.
- **Single-column `service_id` FK** — rejected; id uniqueness is global, so org A could point at org B’s service.

## Related

- Linear: [PLA-1032](https://linear.app/feelingmindful/issue/PLA-1032)
- [Feature: Camp Logistics](../../context/intent/feature-camp-logistics.md)
- [Feature: Shifts and Labor](../../context/intent/feature-shifts-and-labor.md)
- [Decision index](../../context/decisions/021-camp-services.md)
- [ADR-013](013-drizzle-rls-enforcement.md), [ADR-061](061-rls-for-browser-sessions-must-key-on-sub.md), [ADR-076](076-select-only-write-revokes.md)
