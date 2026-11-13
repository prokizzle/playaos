# Decision: Docs-only PRs short-circuit required CI checks in-repo

## Context

Required GitHub checks must report **success** for auto-merge. Skipping the jobs
entirely leaves them neutral and blocks merge now that Graphite is gone.

## Decision

Detect docs-only diffs in an explicit `ci_gate` job; required jobs always run but
no-op when `docs_only=true`. Detection uses GitHub’s bundled API client rather than host-installed CLI tools. API failures, empty/malformed responses and truncated lists run the full suite. No third-party CI optimizer.

See [ADR-056](../../docs/decisions/056-ci-skip-docs-only-prs.md).

## Outcomes

- 2026-10-12: PLA-1419 removes the missing-runner-CLI failure found in PR #2144. Regression coverage executes the workflow script against paginated file lists and uncertainty cases.
- 2026-11-13: playa-0i3qp.11.135 adds a `scan` output. Camp-only PRs, and PRs that edit only an event inventory TSV, now run the root tests that read source from disk; such a TSV-only PR is no longer docs-only. See the ADR-056 amendment.

## Related

- [ADR-056](../../docs/decisions/056-ci-skip-docs-only-prs.md)
- [Decision: Merge to main through a GitHub merge queue](068-github-merge-queue.md)
- [Anti-Pattern: Suite that looks like a gate but isn’t](../knowledge/anti-patterns/coverage-theatre-manual-only-suite.md)

## Status
- **Created**: 2026-09-14 (Phase: Build)
- **Status**: Accepted
