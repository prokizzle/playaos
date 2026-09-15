# Decision: Docs-only PRs short-circuit required CI checks in-repo

## Context

Required GitHub checks must report **success** for auto-merge. Skipping the jobs
entirely leaves them neutral and blocks merge now that Graphite is gone.

## Decision

Detect docs-only diffs in an explicit `ci_gate` job; required jobs always run but
no-op when `docs_only=true`. No third-party CI optimizer.

See [ADR-056](../../docs/decisions/056-ci-skip-docs-only-prs.md).

## Related

- [ADR-056](../../docs/decisions/056-ci-skip-docs-only-prs.md)

## Status
- **Created**: 2026-09-14 (Phase: Build)
- **Status**: Accepted
