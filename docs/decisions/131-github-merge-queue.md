# ADR-131: GitHub merge queue on main

**Status**: Accepted
**Date**: 2026-11-03

## Context

Branch protection on `main` requires `Unit Tests`, `Lint`, `Type Check`, `Build` and `CI gate`
with `strict: true`: a PR must be up to date with `main` before it merges. CI takes 60–90 minutes
on the shared self-hosted runners. Every merge to `main` therefore flips every other armed PR to
`BEHIND`, each needs `update-branch` and a fresh CI run, and only one of them can land per
cycle. Auto-merge throughput collapses to roughly one PR per CI run, and agents spend most of
their time re-updating branches.

## Decision

1. **Merge queue on `main`** (squash, build concurrency 2, minimum group size 1, status check
   timeout 90 minutes). `gh pr merge <n> --auto --squash` enqueues a PR once its own checks pass
   and threads are resolved; the queue tests it on top of `main` and everything ahead of it.
2. **`required_status_checks.strict` is turned off.** The queue's merge-group build is what
   proves a PR against the latest `main`, so PR branches no longer need to be up to date.
3. **`ci.yml` triggers on `merge_group` (`checks_requested`)**, so the same five required checks
   report on the merge group. No other workflow produces a required check, so no other workflow
   gains the trigger.
4. **A merge group runs everything.** It has no PR diff, so `ci_gate` (ADR-056) skips detection
   there: the `docs_only` step output is unset, which downstream treats as `false`, and every camp suite is selected, by the same fail-safe that
   already covers `push`. Unit tests on a merge group run the full suite with the coverage gate,
   while pull requests can stay on cheaper selection. The merge group is the last check before
   `main`, so it is the one that must not be narrowed.

Ordering: the workflow change lands first. Enabling the queue before `ci.yml` reports on
`merge_group` would leave every group waiting on checks that never run.

## Consequences

- **+** Armed PRs no longer go `BEHIND` after each merge; the queue serialises them itself.
- **+** No `update-branch` churn and no CI rerun just to catch up with `main`.
- **+** Every change is tested against the exact `main` it lands on, as `strict` intended.
- **−** Each merge group runs the full suite, on top of the PR's own run.
- **−** A failing group ejects its PR and rebuilds the PRs behind it, costing a cycle.
- **−** PR checks no longer prove the PR against the latest `main`; only the queue does.

## Cross-references

- `.github/workflows/ci.yml` — `merge_group` trigger, `ci_gate` fail-safe
- [ADR-056](056-ci-skip-docs-only-prs.md) — `ci_gate` docs-only and camp selection
- Context Mesh index: [`context/decisions/068-github-merge-queue.md`](../../context/decisions/068-github-merge-queue.md)
