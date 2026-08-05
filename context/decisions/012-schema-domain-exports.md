# Decision: Schema Domain Subpath Exports

## Context

`@playa-os/db/schema` was a single barrel that re-exported the entire Drizzle schema. In Node
(API and workers), importing one table still evaluated the full multi-thousand-line module,
inflating cold starts and coupling every consumer to every domain.

## Decision

Physically split high-traffic tables into domain modules and publish them as package subpaths
(ADR-064), while keeping `@playa-os/db/schema` as a compatibility barrel:

- Prefer tight imports such as `@playa-os/db/schema/profiles`, `/organizations`, `/payments`,
  `/shifts`, `/shelters`, `/applications`, `/listings`, `/bm-sync`, and related domains.
- Use `@playa-os/db/schema/tenancy` when auth + org + profile are needed together.
- Use `@playa-os/db/schema/enums` for shared `pgEnum` definitions.

New domain tables continue to land in their own module and subpath as the PLA-901 extraction
proceeds.

## Rationale

Subpath modules load only what the caller needs. Quiet re-exports from a mega-barrel do not fix
evaluation cost — definitions must live in separate files. The compatibility barrel preserves
existing imports during the migration.

## Alternatives Considered

Keeping a single schema entry and relying on tree-shaking was rejected: Node consumers evaluate
the full module graph regardless. Splitting packages per domain would over-fragment the db package.

## Outcomes

Domain slices for shelters, shifts, applications, documents, payments, member tags/groups,
camp years, checklists, listings, packing, inventory, bikes, tasks, meetings, kitchen, and
vendors shipped through PLA-901 follow-ons. Further slices continue as touch points appear.

## Related

- [Project Intent](../intent/project-intent.md)
- [Decision: Monorepo Architecture](002-monorepo-architecture.md)
- [Decision: Package Boundaries](013-package-boundaries.md)
- [Pattern: Schema Domain Imports](../knowledge/patterns/schema-domain-imports.md)
- ADR: [064](../../docs/decisions/064-db-schema-domain-subpath-exports.md)

## Status
- **Created**: 2026-08-04 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation
