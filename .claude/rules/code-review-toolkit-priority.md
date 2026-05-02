---
description: Which review agents to trust + how to triage them. Read when babysitting a PR, processing review feedback, or running a proactive review pass before opening a PR.
alwaysApply: false
---

# Code review toolkit — priority + triage

Based on direct evidence from PRs #154–#163, here's the reviewer ranking and how to triage findings.

## CI bots (review your PRs automatically)

### 1. Cursor Bugbot — highest signal on real correctness bugs

Trust this one nearly unconditionally. Severity labels are meaningful.

Track record from this cycle:
- Caught the admin-tier swap-at-cap regression (PR #158)
- Caught the invite-pending → updateStatus-approve member-cap bypass (PR #158, HIGH severity — real security gap, would have shipped)
- Caught the inverted `null as never` exhaustiveness check (PR #160)
- Caught the Card slot-styling visual regression (PR #163) that the e2e specs missed

Triage: **address every finding**. False-positive rate near zero.

### 2. Copilot — best at API design + latent pre-existing bugs

Particularly good at "doc says X but impl does Y" mismatches.

Track record:
- FeatureGate-vs-CASL mismatch (PR #161 — predated this work, been silently broken)
- `super_admin` bypass regression caught my own PR-description claim being wrong (PR #162)
- `noPadding`-in-headless-but-unused (PR #163)
- Card hardcoded `data-testid` blocking consumer customization (PR #163)
- "Add New Date" inline-heading visual regression (PR #163)

Triage: **address all findings**. Often surfaces issues that nobody else sees because Copilot reads the type system + JSDoc carefully.

### 3. Greptile — best at architectural asymmetry + data-flow

P1/P2 severity tags reliable.

Track record:
- `countUsage("admins")` vs `countUsage("members")` asymmetry (PR #158, P1, fundamental)
- Atomic claim+update bug (PR #154, P1)
- Stale Drizzle pgView SQL (PR #157, CRITICAL)
- Cross-tenant `resolveTierDues` bug (PR #157)

Triage: **address P1 always, P2 usually**. Strong on cross-file consistency.

### 4. CodeRabbit — solid Major findings, lots of Low-value noise

Triage **by severity tier**.

Real wins (Major):
- Vacuous-test-pass on PR #159
- e2e column-header collision on PR #161
- a11y `htmlFor`-required on PR #163
- `focus:` → `focus-visible:` on PR #163

Real noise (Low value / Nitpick):
- Long-sentence readability
- Globs over-narrowing/over-broadening
- Doc style preferences

Triage: **address Major + Quick win**. Skip "Low value" / "Nitpick" tier unless you have time to spare.

## Local agents (invoke proactively)

### `simplify` skill (3 parallel agents: reuse / quality / efficiency)

Run **BEFORE opening the PR**. Cheaper than discovering the same finding via CI bot review.

Track record: caught the `src/config/plans.ts` shim regression and the `invite` admins-cap bypass on PR #158 before it opened.

Don't run after CI bots have already reviewed — redundant, low ROI.

### `/pr-review-toolkit:silent-failure-hunter`

Run **for sensitive PRs**: security, billing, schema, auth, error handling. Catches `assertPlanLimit` propagation issues on PR #158 before CI even started.

Skip for routine refactors / docs PRs.

### `/pr-review-toolkit:pr-test-analyzer`

Useful for catching test coverage gaps on substantial features. Skip for small PRs.

### `/pr-review-toolkit:type-design-analyzer`

Run when introducing new types or a new error class hierarchy. Skip otherwise.

### `superpowers:code-reviewer`

Generalist. Useful as a backup when the specialized agents above don't fit. Less specific than CI bots in practice.

## Workflow recommendations

1. **Before opening the PR**: run the `simplify` skill (3-agent batch). Address findings.
2. **For sensitive PRs**: also run `/pr-review-toolkit:silent-failure-hunter`.
3. **Open the PR**, let CI bots review.
4. **Triage round 1** in this order: Bugbot → Copilot → Greptile → CodeRabbit (filter to Major).
5. **Address all real findings** in one consolidated commit per round, with a comment summarizing what changed.
6. **Resolve threads** as you address them — leaving them unresolved blocks auto-merge.
7. **Re-watch CI** for the new commit. Repeat from step 4 until threads are zero.
8. **Don't chase Low-value nitpicks** unless the PR is otherwise ready and you have spare time.

## Don't

- **Don't dismiss a Bugbot finding** without verifying it. ~zero false positive rate in this cycle.
- **Don't run the local simplify agents after CI bots reviewed** — duplicate effort, the bots already covered it.
- **Don't accept all CodeRabbit nitpicks**. The Low-value tier is genuinely low value; you'll bikeshed forever.
- **Don't skip Bugbot's "skipping" status** — sometimes that's the indicator it had nothing to flag, but check the actual review on the PR before assuming.

## Tracking

Severity-tier reliability per bot, from this cycle:

| Bot | Severity tier | Real-bug rate (this cycle) |
|---|---|---|
| Cursor Bugbot | (unlabeled / shows in summary) | ~100% |
| Copilot | (unlabeled review comments) | ~95% |
| Greptile | P1 | ~100% |
| Greptile | P2 | ~80% |
| CodeRabbit | Major | ~85% |
| CodeRabbit | Minor / Quick win | ~60% |
| CodeRabbit | Low value / Nitpick | ~30% |

Re-evaluate this rule every ~10 PRs as bot capabilities shift.
