# Decision: Merge to main through a GitHub merge queue

## Context

Strict up-to-date branch protection plus 60–90 minute CI meant every merge to `main`
pushed every other armed PR back to `BEHIND`.

## Decision

`main` merges through a GitHub merge queue with `strict` off. `ci.yml` reports the
required checks on `merge_group`, where there is no PR diff, so every suite runs.
`gh pr merge --auto --squash` enqueues; branches do not need `update-branch`.

See [ADR-131](../../docs/decisions/131-github-merge-queue.md).

## Related

- [ADR-131](../../docs/decisions/131-github-merge-queue.md)
- [ADR-056](../../docs/decisions/056-ci-skip-docs-only-prs.md)
- [Decision: Docs-only PRs short-circuit required CI checks](032-ci-docs-only-gate.md)

## Status
- **Created**: 2026-11-03 (Phase: Build)
- **Status**: Accepted
