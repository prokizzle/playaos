# Coverage Wave 5+: Qodo Cover + Remaining Strategy

> **Status:** Draft. Wave 4 ended at 80.00% branch coverage. Target is 88%. Gap: ~672 branches across mostly action files, API routes, and complex components.

**Goal:** Reach 88% branch coverage using AI-assisted test generation and parameterized render tests.

**Tech Stack:** Vitest 4.x (v8 coverage), Cobertura reporter (already added in Wave 4), Qodo Cover (`pip install git+https://github.com/qodo-ai/qodo-cover.git`).

---

## Wave Recap (1–4)

| Wave | Strategy | Branches gained |
|---|---|---|
| 1 | Selector extraction (shelter-wizard, arrival-departure, givebutter, dispatcher) | ~24 |
| 2 | Pure gate tests + formatActivitySummary switch | ~62 |
| 3 | signatures, directory-profile-card selectors, sheets/transactions selectors | ~42 |
| 4 | Render tests (directory-profile-card) + email template tests (onboarding-reminder, travel-date-nudge) + browserslist | ~62 |
| **Total so far** | | **~190 branches** |

**Where we are:** Branches 80.00% (6695/8369). Target 88% requires +672 covered branches.

## Strategy by Path

### Path A: Defensive `/* v8 ignore */` (rejected for now)

Auditing showed many `if (auditError) throw...` and `if (insertError) throw...` are genuinely defensive — never reachable in mocked tests but required for production safety. Adding ignore comments could reclaim 50–100 branches but is **not the user's preferred approach** (see `~/.claude/rules/common/coding-style.md`: "Never silently swallow errors").

**Use case:** Apply ignores ONLY to lines flagged as unreachable defensive guards (e.g., audit-log error checks where main op already succeeded). Conservative target: 30–50 ignores.

### Path B: Qodo Cover (AI test generation) — recommended primary

Qodo Cover is an AI agent that:
1. Takes a source file + existing test file + coverage report
2. Asks an LLM to generate candidate tests targeting uncovered branches
3. Runs each test, **only keeps tests that pass AND raise coverage**
4. Iterates until reaching desired coverage or max iterations

**Setup (one-time):**

```bash
# Install
pip install git+https://github.com/qodo-ai/qodo-cover.git

# Set OpenAI key (or other supported LLM)
export OPENAI_API_KEY=sk-...

# Vitest already outputs Cobertura via the reporter we added in Wave 4
pnpm test:coverage
# This produces coverage/cobertura-coverage.xml
```

**Run (per file):**

```bash
cover-agent \
  --source-file-path "src/app/(portal)/admin/shifts/actions.ts" \
  --test-file-path "src/app/(portal)/admin/shifts/actions.test.ts" \
  --project-root "$(pwd)" \
  --code-coverage-report-path "coverage/cobertura-coverage.xml" \
  --test-command "pnpm test -- src/app/(portal)/admin/shifts/actions.test.ts --coverage --coverage.reporter=cobertura" \
  --test-command-dir "$(pwd)" \
  --coverage-type "cobertura" \
  --desired-coverage 90 \
  --max-iterations 6
```

**Top targets in priority order:**

| File | Uncovered branches | Has test file? |
|---|---|---|
| `src/lib/webhooks/givebutter.ts` | 76 | yes |
| `src/app/(portal)/member/onboarding/shelter-wizard.tsx` | 56 | partial |
| `src/app/(portal)/admin/shifts/actions.ts` | 43 | yes |
| `src/app/(portal)/member/profile/profile-form.tsx` | 39 | partial |
| `src/app/(portal)/member/shelter/actions.ts` | 39 | yes |
| `src/app/(portal)/admin/accounts/actions.ts` | 33 | yes |
| `src/app/(portal)/member/onboarding/actions.ts` | 31 | yes |

**Estimated yield:** If Qodo Cover hits even 50% of remaining uncovered branches across these files (200/400), we cross ~83%.

**Cost:** ~$0.10–$0.50 per file in OpenAI API calls (varies by file size + iterations).

### Path C: Parameterized RTL render tests — proven 8.6× density

Wave 4 demonstrated parameterized `it.each` tests cover JSX conditional branches efficiently:
- `directory-profile-card.tsx`: 32 → 1 uncovered (36 tests, ~30 min work)
- `onboarding-reminder.tsx`: 16 → 0 uncovered (14 tests, ~20 min work)
- `travel-date-nudge.tsx`: 15 → 0 uncovered (12 tests, ~20 min work)

**Recommended next targets** (highest JSX-conditional density):

| File | Uncovered branches | Notes |
|---|---|---|
| `src/lib/email/templates/chat-group-invitation.tsx` | 15 | Same pattern as onboarding-reminder |
| `src/lib/email/templates/shift-assignment-notification.tsx` | 12 | Same pattern |
| `src/lib/email/templates/interview-confirmation.tsx` | 12 | Same pattern |
| `src/lib/email/templates/interview-cancellation.tsx` | 11 | Same pattern |
| `src/components/data-table/data-table.tsx` | 16 | Generic data table — used widely |

**Estimated yield:** ~66 branches across 5 email templates (1–2 hours work) → +0.8pp.

### Path D: Browserslist + nextcov check (DONE in Wave 4)

`nextcov check` flagged missing browserslist (now fixed). Future: enable `productionBrowserSourceMaps` if pursuing E2E coverage with Playwright.

## Recommended Wave 5 Execution

1. **Day 1:** Run Qodo Cover against the 7 highest-uncovered action files. Review and merge ~50% of generated tests. Target: +200 branches → **~82.5%**.

2. **Day 2:** Add parameterized RTL tests for 5 remaining email templates. Target: +60 branches → **~83.2%**.

3. **Day 3:** Run Qodo Cover against API route files and webhook handlers. Target: +150 branches → **~85%**.

4. **Day 4:** Add render tests for `data-table.tsx`, `sign-dialog.tsx` interaction handlers, `transactions-table.tsx`. Target: +50 branches → **~85.6%**.

5. **Day 5:** Audit + apply `/* v8 ignore next -- @preserve */` to 30–50 truly defensive guards. Target: +0.5pp via denominator reduction → **~86%**.

6. **Day 6:** Last-mile: address whatever remains via targeted tests. Final target: **88%**.

## Open Questions

- Qodo Cover license: AGPL-3.0. Verify acceptable for the project.
- OpenAI cost budget: ~$5–$20 total for full 7-file run.
- Whether to also try alternatives: GitHub Copilot test mode, Codium AI VS Code extension, Cursor's test generation.

## Quick Reference: Defensive Guard Pattern

```ts
// ✅ Wrap genuinely-unreachable defensive checks
const { data, error } = await supabase.from("audit_log").insert({ ... });
/* v8 ignore next 1 -- @preserve */
if (error) throw new Error(`Audit log failed: ${error.message}`);

// ❌ Don't ignore meaningful error paths
if (someValidationError) {
  /* not unreachable — should be tested */
  throw new ValidationError(...);
}
```
