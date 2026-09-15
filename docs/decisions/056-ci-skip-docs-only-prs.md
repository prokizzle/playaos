# 056. Skip heavy CI work for docs-only pull requests

**Status:** Accepted (amended 2026-09-14 — Graphite removed)

**Date:** 2026-07-25

## Context

`.github/workflows/ci.yml` triggers on `pull_request:` with **no path filter**, so every PR would otherwise run the full self-hosted pipeline — `Lint`, `Type Check`, `Build`, `Unit Tests` (~3 min) — even when the diff is only Markdown / `docs/**`. Those four names are branch-protection **required checks**. A naive `paths-ignore:` on the workflow trigger leaves them permanently "waiting for status" and **blocks merge**.

The first version of this ADR folded a docs-only detector into Graphite's `optimize_ci` job and relied on **skipped** required checks reporting neutral, which the Graphite merge queue treated as passing. Graphite is no longer in the stack (2026-08-04); GitHub-native auto-merge requires those checks to report **success**, not skipped/neutral. The Graphite action itself was dead weight (`GRAPHITE_TOKEN` unused for real stack dedup).

## Decision

1. **Remove** `withgraphite/graphite-ci-action` from `ci.yml` and `lint-postgres-migrations.yml`. No stack-dedup skip.
2. **`ci_gate` job** (pull_request only for detection): list changed files via `gh api --paginate …/files` and set `docs_only=true` **iff every changed file matches `^docs/` or `.md$`**. On `push` to main, `docs_only` is forced `false`. Fail-safe: any error leaves the output unset → treated as `false` → full suite runs.
3. **Required jobs always run** (`Lint` / `Type Check` / `Build` / `Unit Tests`). When `docs_only=true`, each job's first step succeeds immediately and every real step is gated with `if: env.DOCS_ONLY != 'true'`, so branch protection sees **success** in seconds instead of ~3 min of install/build/test.
4. Migration squawk stays path-filtered on the workflow `on.pull_request.paths` only — no separate optimizer job.

Scope of docs-only: `docs/**` and any `*.md` (ADRs, Context Mesh, READMEs). Workflow files, `llms.txt`, config, and code are **not** docs → full CI.

## Consequences

- **+** Docs/ADR PRs finish required checks in seconds without lying to branch protection.
- **+** No third-party CI optimizer dependency; detection is explicit and owned in-repo.
- **+** Fail-closed: uncertain detection runs the full suite.
- **−** Content-based: a PR that touches docs **and** any non-docs file correctly runs full CI.
- **−** Depends on `gh` + the files API on the self-hosted runner; if unavailable, full CI runs (status quo).

## Cross-references

- `.github/workflows/ci.yml` — `ci_gate` + per-job `DOCS_ONLY` short-circuit
- `.github/workflows/lint-postgres-migrations.yml` — path filter only (Graphite job removed)
- Context Mesh index: [`context/decisions/032-ci-docs-only-gate.md`](../../context/decisions/032-ci-docs-only-gate.md)
