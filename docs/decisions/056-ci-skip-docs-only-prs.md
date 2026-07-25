# 056. Skip heavy CI jobs for docs-only pull requests

**Status:** Accepted

**Date:** 2026-07-25

## Context

`.github/workflows/ci.yml` triggers on `pull_request:` with **no path filter**, so every PR runs the full self-hosted pipeline — `lint`, `type check`, `build`, `unit tests` (~3 min). The only existing skip is the `optimize_ci` job (Graphite's `graphite-ci-action`), which dedups **redundant runs across a Graphite stack** (a commit whose tree is already covered by a parent PR's run) — it is *not* content-aware. A standalone docs-only PR (e.g. an ADR) is not "covered by a parent," so it runs the entire suite to verify a Markdown change that has no code to lint, type-check, build, or test.

`Lint` / `Build` / `Type Check` / `Unit Tests` are branch-protection **required checks**, so a naive `paths-ignore:` on the trigger would leave them permanently "waiting for status" and **block merge** of docs PRs.

The repo already has the right plumbing: downstream jobs gate on `needs: optimize_ci` + `if: needs.optimize_ci.outputs.skip == 'false'`, and when `optimize_ci` legitimately skips, the skipped required jobs report a **neutral** result that the Graphite merge queue accepts (that is exactly how the stack-dedup skip merges today).

## Decision

Extend `optimize_ci` with a second, content-based skip signal and **fold it into the existing `skip` output** — no downstream job edits:

- A `Detect docs-only change` step (pull_request only, `continue-on-error`) lists the PR's changed files via the GitHub API (`gh api --paginate .../files`, so a >100-file PR cannot slip a code file past the check) and sets `docs_only=true` **iff every changed file matches `^docs/` or `.md$`**.
- `outputs.skip` becomes `true` when, on a pull_request, **either** the Graphite optimizer reports the tree covered **or** `docs_only == 'true'`; on `push` to main it is forced `false` (unchanged — main CI is never skipped).

**Fail-safe, preserved:** both detection steps are `continue-on-error`, and `skip` falls back to `'false'` on any failure (missing `gh`/token, fork PR, API error, empty diff, unexpected file). A docs-only skip only happens when the change is *definitively* docs-only; anything else runs the full suite. A docs-only commit is "untested" only because there is nothing to test.

Scope: `docs/**` and any `*.md` (ADRs, READMEs, package docs). Workflow files (`.github/**/*.yml`), `llms.txt`, config, and code are **not** docs → full CI runs.

## Consequences

- **+** Docs/ADR PRs skip ~3 min of self-hosted CI (this ADR's own PR included).
- **+** Reuses the existing skip mechanism — one job changed, zero downstream `if:` edits, same neutral-result-accepted-by-the-queue path the stack-dedup skip already relies on.
- **+** No new action dependency; uses `gh` (already on the runners) + the API, pagination-safe.
- **−** Skipped required checks show **neutral/skipped**, not green — this relies on the Graphite merge queue treating neutral as passing (already true for the stack-dedup skip). If the repo ever moves to GitHub-native required-status merging, docs-only PRs would need those checks to still report (e.g. a tiny "reports success when skipped" shim).
- **−** Content-based: a PR that touches docs **and** any non-docs file correctly runs full CI (no partial optimization). A docs change that a test happens to snapshot would be skipped — accepted as rare/low-risk.
- **−** Depends on `gh` + the files API being reachable from the self-hosted runner; if not, the step fails closed to "run full CI" (status quo), so the worst case is no optimization, never an unsafe skip.

## Cross-references

The `optimize_ci` job in `.github/workflows/ci.yml` (Graphite stack-dedup skip); this change adds the docs-only signal to the same job.
