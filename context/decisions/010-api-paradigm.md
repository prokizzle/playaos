# Decision: API Paradigm — REST Canonical, tRPC Frozen

## Context

`services/api` grew three surfaces: REST `/api/v1`, an embed API for cross-origin widgets, and
tRPC. Maintaining all three as first-class was duplicated effort.

## Decision

**REST `/api/v1` is canonical** (ADR-054). It backs the published `@playaos/api-client` SDK and the
OpenAPI document, and serves first-party and external consumers alike. `/api/embed/v1` serves
cross-origin iframe widgets. **tRPC is frozen** — no new procedures — and is retired router by
router as each is proven consumerless.

All three are thin adapters over `@playa-os/portal-data`.

## Rationale

tRPC's advantage is end-to-end type inference for a same-repo client, which this product does not
have: the portal and platform consume the API cross-origin via the generated SDK, so they get types
from the OpenAPI contract anyway. tRPC was re-wrapping `portal-data` for no consumer.

REST is also what external integrators expect, and only one surface can be the documented one.

## Alternatives Considered

Keeping tRPC as the internal API and REST as the external one was the prior arrangement; it was
abandoned because it doubled the adapter layer without a client that benefited.

## Outcomes

tRPC removal is incremental — a router is retired once proven to have no consumers (PLA-683,
PLA-937).

## Related

- [Project Intent](../intent/project-intent.md)
- [Feature: Public API and Embeds](../intent/feature-public-api-and-embeds.md)
- [Decision: Monorepo Architecture](002-monorepo-architecture.md)
- [Pattern: Zod Boundary Validation](../knowledge/patterns/zod-boundary-validation.md)
- ADRs: [041](../../docs/decisions/041-v1-cursor-pagination-envelope.md), [054](../../docs/decisions/054-api-paradigm-rest-canonical-trpc-frozen.md)

- [Pattern: Domain Logic in portal-data](../knowledge/patterns/domain-logic-in-portal-data.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation.
