# Anti-pattern: Suite that looks like a gate but isn't

## What not to do

Ship a test suite (or a workflow file) that *reads* as PR coverage — specs in
`e2e/`, a green check name, a checklist item — while the only trigger is
`workflow_dispatch` (or nothing). Reviewers and agents treat the suite as a
regression net. It is not.

This is worse than having no suite: it creates false confidence.

## How it showed up here

`.github/workflows/e2e.yml` was manual-only for months (PLA-1046). Specs like
`e2e/login.public.spec.ts` and `e2e/mcp-widget-csp.public.spec.ts` looked like
merge protection. They never ran on a PR.

## Fix

Pick one and make the repo honest:

1. **Run it** on a schedule and/or path-filtered PRs, or
2. **Say so** next to the suite — `CLAUDE.md`, a header on the config, and a
   note in any spec that would otherwise be mistaken for a gate.

Do not leave "coverage theatre." A guard that quietly never runs is the same
class of mistake as a pre-push hook that no-ops when Docker is down.

## Related failure: a gate that always takes its fallback

PR #2144’s CI gate logged `gh: command not found`; `continue-on-error` kept CI green but every docs-only PR ran the heavy pipeline. A workflow definition is not evidence that its optimization works. PLA-1419 uses the bundled GitHub API client instead of assuming CLI tools exist on the runner.

Verify a representative live run: the detector must output true, each required job must report success, and dependency installation/build/test steps must be skipped. Local tests should execute the actual detector script, including API failures and partial/truncated file lists.

- [Decision: Docs-only CI gate](../../decisions/032-ci-docs-only-gate.md)
