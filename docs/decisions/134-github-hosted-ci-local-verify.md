# ADR-134: GitHub-hosted CI with local verification

**Status**: Accepted
**Date**: 2026-11-18

## Context

Every CI job ran on a self-hosted ARC runner fleet on the self-hosted runner host. That machine is gone, so every
`runs-on: self-hosted` job queues forever. The only runners left are GitHub-hosted, and this
private repo gets 3,000 hosted minutes a month.

The old pipeline cannot fit in that budget. A core PR ran Lint, Type Check, Unit Tests and Build,
about 50–60 minutes of billed time, and every merge to `main` ran the full suite with coverage
again. At roughly 100 merges and 150 PR pushes a month, that is well over 10,000 minutes.

## Decision

1. **Every workflow runs on `ubuntu-latest`** (except the manual iOS smoke on `macos-15`). The
   Lint job's runner guard now fails on any `self-hosted` label, because such a job would queue
   forever and block merges without failing.
2. **Pull requests run only `CI gate` and `Lint` on GitHub.** `Type Check`, `Unit Tests` and
   `Build` keep their names but are skipped on `pull_request` by a job-level `if`. A skipped job
   reports success, so the existing required check names stay valid.
3. **`pnpm verify:local` (`scripts/ci/local-verify.sh`) runs those suites on the developer's
   machine.** It uses the same scope selection as `ci_gate`, runs one heavy step at a time under
   `nice` with Vitest capped at 2 workers, and posts the commit status `Local verify` on HEAD. It
   refuses to run on a dirty tree, so the status describes exactly the tested commit.
4. **Branch protection requires `Local verify`** alongside `CI gate` and `Lint`. A PR cannot merge
   until someone ran the script on its exact head commit.
5. **`main` gets the full suite once a night** (`schedule`, 09:00 UTC): Type Check plus the full
   unit suite, Monday to Saturday without coverage and on Sunday with the coverage gate. The
   first hosted run showed the coverage suite exceeds 43 minutes on a 2-core runner, too much to
   spend nightly. Push-to-main no longer triggers CI. The nightly run skips the app
   builds: they are too heavy for a 2-core hosted runner, verify:local already built them, and
   Vercel builds again on deploy. `workflow_dispatch` runs everything, builds included.
6. **E2E is manual-only.** A run takes up to 90 minutes, so a nightly schedule alone would spend
   most of the budget.

Expected spend: about 4 minutes per PR push (CI gate plus Lint), about 40 minutes per nightly run
(about 60 on Sunday),
plus small jobs such as Linear Release and Squawk. That is roughly 2,000 minutes a month.

## Consequences

- The status is an attestation, not a proof. Anyone with a token can post it. This matches the
  trust model of the RLS pre-push hook's `SKIP_RLS_TESTS`, and the nightly run catches what
  slips through.
- A PR's local run tests its branch, not its merge with the latest `main`. `strict` stays off,
  so semantic conflicts between two PRs can first appear on the nightly run. Serialize
  conflicting PRs, as before.
- Dependabot PRs get no local run of their own. The orchestrator session runs `verify:local` on
  them before they merge.
- Heavy checks now cost wall-clock time on the developer's machine instead of minutes.

## Related

- [ADR-056](056-ci-skip-docs-only-prs.md): `ci_gate` scope selection, reused by `verify:local`
- [ADR-131](131-github-merge-queue.md): merge queue. The `merge_group` trigger stays, and a
  merge group still runs the full suite.
