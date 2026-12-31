# Decision: Extracted libraries live in their own repos

## Context

Some PlayaOS code is useful outside a camp portal (RLS snapshot and lint, pg_cron HTTP jobs, the waiver/contract builder, API clients). The owner wants it published as standalone open-source libraries. The repo is AGPL-3.0 and the existing publishable scope `@playaos/*` is PlayaOS-branded.

## Decision

- Each extracted library lives in its own repo, `github.com/prokizzle/<name>`, MIT-licensed, published to npm as `@prokizzle/<name>` from that repo.
- PlayaOS consumes it as a normal npm dependency on a published version. PlayaOS-specific configuration stays in the consuming package.
- Extraction: build and publish the library in its repo first, then one PlayaOS PR adds the dependency and deletes the moved code.
- Fixes land in the library first; PlayaOS then bumps the version.

See [ADR-140](../../docs/decisions/140-extracted-libraries-prokizzle-scope.md).

## Related

- [Decision: Public core repo, private camp repos](077-public-core-private-camp-repos.md)
- [ADR-140](../../docs/decisions/140-extracted-libraries-prokizzle-scope.md)
- [Decision: Camp consumer registry](075-camp-consumer-registry.md)

## Status
- **Created**: 2026-12-27 (Phase: Build)
- **Status**: Accepted
