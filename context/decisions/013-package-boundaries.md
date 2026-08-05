# Decision: Shared vs Portal-Data Package Boundaries

## Context

`packages/shared` is a small leaf package while camp domain logic lives in `packages/portal-data`.
A tech-debt framing suggested merging them or deleting shared in favour of renaming portal-data.

## Decision

Keep both packages with a one-way dependency arrow `portal-data → shared` (ADR-065):

| Package | Role |
|---|---|
| `@playa-os/shared` | Leaf platform primitives — host/domain helpers, feature flags, storage helpers, embed constants, client-safe errors, role constants. No Drizzle / org-scoped DB. |
| `@playa-os/portal-data` | Camp domain layer — contracts, queries, mutations, email/payments/applications orchestration. May depend on `@playa-os/db` and portal-infra. |

Put new code in `shared` when it must be importable from client bundles, MCP, API middleware, or
casl without pulling portal server code. Put new code in `portal-data` when it reads or writes
camp data or encodes org-scoped business rules.

## Rationale

Merging portal-data into shared would force DB and server orchestration into every shared
consumer and break client bundles. Deleting shared would lose a place for pure, client-safe
primitives. The packages answer different layering questions, not the same one twice.

## Alternatives Considered

Merge portal-data into shared; delete shared and rename portal-data. Both rejected in ADR-065.

## Outcomes

Outcomes to be documented as package boundary violations are found and fixed. The decision
remains Accepted.

## Related

- [Project Intent](../intent/project-intent.md)
- [Decision: Monorepo Architecture](002-monorepo-architecture.md)
- [Decision: Schema Domain Exports](012-schema-domain-exports.md)
- [Pattern: Domain Logic in portal-data](../knowledge/patterns/domain-logic-in-portal-data.md)
- ADR: [065](../../docs/decisions/065-shared-vs-portal-data-package-boundaries.md)

## Status
- **Created**: 2026-08-04 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation
