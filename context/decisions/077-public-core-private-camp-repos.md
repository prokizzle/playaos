# Decision: Public core repo, private camp repos

## Context

The core is developed in a private repository and exported to public `playaos`. The two have diverged, and outside contributions would need porting back by hand.

## Decision

- Public `prokizzle/playaos` becomes the only core repository. The export stops and the private repository is archived.
- Each real camp app returns to its own private repository and consumes published `@playaos/*` versions.
- Core merges publish `next` prereleases so camp changes do not wait for a stable release.
- Reference templates stay in the core workspace.

The migration has not started. Until a camp app moves, its workspace rules still apply. See [ADR-141](../../docs/decisions/141-public-core-repo-private-camp-repos.md).

## Related

- [Decision: Camp sites share the workspace](046-camp-sites-workspace.md)
- [Decision: Wafflecamp mobile workspace](064-wafflecamp-mobile-workspace.md)
- [Decision: Camp consumer registry](075-camp-consumer-registry.md)
- [Decision: Extracted libraries](076-extracted-libraries-prokizzle-scope.md)
- [Feature: Camp websites](../intent/feature-camp-websites.md)

## Status
- **Created**: 2026-12-31 (Phase: Plan)
- **Status**: Accepted; migration not started
