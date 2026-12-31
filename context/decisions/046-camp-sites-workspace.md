# Decision: Camp sites share the workspace

## Decision
Import Wafflecamp and BRC as independently deployed workspace apps that consume supported API/UI contracts. Scope validation through changed paths and dependency consumers. Canonical choice, alternatives and rollback: [ADR-120](../../docs/decisions/120-camp-sites-in-the-workspace.md).


Camp-only unit jobs build their consumer dependencies before tests; core jobs already
build all workspace packages. See ADR-120's camp-only dependency outcome.

## Related
- [Decision: Public core repo, private camp repos](077-public-core-private-camp-repos.md)
- [Decision: Camp consumer registry and reference templates](075-camp-consumer-registry.md)
- [Pattern: Camp consumer isolation](../knowledge/patterns/camp-consumer-isolation.md)
- [Anti-pattern: Unbounded local validation](../knowledge/anti-patterns/unbounded-local-validation.md)
- [Feature: Camp websites](../intent/feature-camp-websites.md)
- [Decision: Monorepo architecture](002-monorepo-architecture.md)
- [Feature: Public API and Embeds](../intent/feature-public-api-and-embeds.md)

## Status
- **Created**: 2026-10-22 (Phase: Build)
- **Status**: Accepted
