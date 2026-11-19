# Decision: GitHub-hosted CI with local verification

## Context

The self-hosted runner fleet is gone. GitHub-hosted minutes are capped at 3,000 a month, far
below what the old per-PR and per-merge suites used.

## Decision

Pull requests run only `CI gate` and `Lint` on GitHub. `Type Check`, `Unit Tests` and `Build`
are skipped on PRs; `pnpm verify:local` runs them on the developer's machine and posts the
required `Local verify` status. `main` runs the full suite nightly. E2E is manual-only.

See [ADR-134](../../docs/decisions/134-github-hosted-ci-local-verify.md).

## Related

- [ADR-134](../../docs/decisions/134-github-hosted-ci-local-verify.md)
- [Decision: GitHub merge queue](068-github-merge-queue.md)
- [Decision: Docs-only PRs short-circuit required CI checks](032-ci-docs-only-gate.md)

## Status
- **Created**: 2026-11-18 (Phase: Build)
- **Status**: Accepted
