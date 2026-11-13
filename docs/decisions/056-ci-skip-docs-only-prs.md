# 056. Skip heavy CI work for docs-only pull requests

**Status:** Accepted (amended 2026-10-12 — bundled API client replaces runner CLI; amended 2026-11-13 — camp-only and inventory-TSV PRs run the root source scanners)

**Date:** 2026-07-25

## Context

`.github/workflows/ci.yml` triggers on `pull_request:` with **no path filter**, so every PR would otherwise run the full self-hosted pipeline — `Lint`, `Type Check`, `Build`, `Unit Tests` (~3 min) — even when the diff is only Markdown / `docs/**`. Those four names are branch-protection **required checks**. A naive `paths-ignore:` on the workflow trigger leaves them permanently "waiting for status" and **blocks merge**.

The first version of this ADR folded a docs-only detector into Graphite's `optimize_ci` job and relied on **skipped** required checks reporting neutral, which the Graphite merge queue treated as passing. Graphite is no longer in the stack (2026-08-04); GitHub-native auto-merge requires those checks to report **success**, not skipped/neutral. The Graphite action itself was dead weight (`GRAPHITE_TOKEN` unused for real stack dedup).

## Decision

1. **Remove** `withgraphite/graphite-ci-action` from `ci.yml` and `lint-postgres-migrations.yml`. No stack-dedup skip.
2. **`ci_gate` job** (pull_request only for detection): list changed files using the bundled GitHub API client in `actions/github-script` (pinned commit), iterating every `/pulls/{number}/files` page and set `docs_only=true` **iff every changed file matches `^docs/` or `.md$`**. On `push` to main, `docs_only` is forced `false`. Fail-safe: API errors emit `false`; an action failure leaves the output unset, also treated as `false`, so the full suite runs.
3. **Required jobs always run** (`Lint` / `Type Check` / `Build` / `Unit Tests`). When `docs_only=true`, each job's first step succeeds immediately and every real step is gated with `if: env.DOCS_ONLY != 'true'`, so branch protection sees **success** in seconds instead of ~3 min of install/build/test.
4. Migration squawk stays path-filtered on the workflow `on.pull_request.paths` only — no separate optimizer job.

Scope of docs-only: `docs/**` and any `*.md` (ADRs, Context Mesh, READMEs). Workflow files, `llms.txt`, config, and code are **not** docs → full CI.

## Consequences

- **+** Docs/ADR PRs finish required checks in seconds without lying to branch protection.
- **+** No third-party CI optimizer dependency; detection is explicit and owned in-repo.
- **+** Fail-closed: uncertain detection runs the full suite.
- **−** Content-based: a PR that touches docs **and** any non-docs file correctly runs full CI.
- **−** Depends on the GitHub files API; API errors, malformed/empty responses, or the 3,000-file truncation boundary run full CI. Renames classify both new and previous paths.
- **+** No host-installed `gh`, `jq`, checkout, or package installation is needed for detection.

## Outcomes

- 2026-10-12: PR #2144 proved the shell detector was falling back to full CI because the self-hosted runner lacks `gh`. PLA-1419 replaces it with GitHub’s bundled API client and exercises the actual inline workflow script, including rename and pagination failure cases. Live docs-only validation is recorded in the issue after rollout.

- 2026-11-03: [ADR-131](131-github-merge-queue.md) adds a `merge_group` trigger. Detection runs only on `pull_request`, so on a merge group the `docs_only` output is unset, treated as `false`, and every suite runs, like `push`.

- 2026-11-13 (amendment, playa-0i3qp.11.135): `ci_gate` gains a `scan` output, from `selectsScannerTests()` in `scripts/ci/camp-scope.mjs`. It selects the Unit Tests step "Run tests that read source files from disk" (the list from `scripts/ci/scanner-tests.mjs`, which includes the canonical-event consumer inventory `--check`) even when `core` is false.
  - **Why:** the root scanners read the camp apps as well. A camp-only PR selected no core suite, so it skipped them. PR #2510 went green with 7 inventory errors in its own files, which would have broken main on its next core run.
  - **What selects `scan`:** whatever selects `core`, any camp app path (`apps/wafflecamp/`, `apps/brc-pickleball-club/`, `apps/wafflecamp-mobile/`), and either event inventory TSV (`SCANNER_DOC_INPUTS`). Empty or malformed input also selects it.
  - **Docs-only rule changes:** `docs_only` is now also false when `scan` is true. A PR that edits only an inventory TSV runs the scanners; any other docs-only PR still finishes in seconds.
  - **Cost:** the scanner step runs with no `pnpm build:packages`, because the root Vitest config resolves workspace packages to their source.

## Cross-references

- `.github/workflows/ci.yml` — `ci_gate` + per-job `DOCS_ONLY` short-circuit
- `scripts/ci/camp-scope.mjs` — `selectScope()` (suites) and `selectsScannerTests()` (the `scan` output)
- `.github/workflows/lint-postgres-migrations.yml` — path filter only (Graphite job removed)
- [ADR-131](131-github-merge-queue.md) — merge queue; merge groups run the full suite
- Context Mesh index: [`context/decisions/032-ci-docs-only-gate.md`](../../context/decisions/032-ci-docs-only-gate.md)
