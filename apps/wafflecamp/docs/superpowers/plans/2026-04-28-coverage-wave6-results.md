# Wave 6 Execution Results

**Date:** 2026-04-28 (same session as Wave 5)
**Branch coverage:** 80.48% → **80.64%** (+0.16pp; +14 branches)

## What was executed

### ✅ T1 — formatRole switch coverage (shift-assignment-notification)

Added 7 parameterized `it.each` tests for the remaining role types:
- `fluffer`, `water`, `pump_trucks`, `placement`, `power_hookup`, `burn_barrel`, `compost_recycling`

Result: shift-assignment-notification.tsx went from 8 uncovered to 1.

### ✅ T2 — data-table.tsx render tests

13 tests covering:
- `getMetaClassName` pure function (3 tests)
- Empty state default + custom (2)
- Basic rendering + meta className (2)
- `overflowVisible` true/false (2)
- DnD path with/without empty state (2)
- `renderSubComponent` clickable rows + non-expanded state (2)

Result: data-table.tsx went from 16 uncovered to 10.

**Remaining 10 uncovered branches in data-table.tsx** (require complex setup):
- `handleDragEnd` complex condition (`active && over && active.id !== over.id && onReorder`) — needs DnD event simulation
- Sub-component expanded row rendering — needs `row.toggleExpanded()` + state tracking
- `header.isPlaceholder` — needs grouped header definitions
- Selected row state (`row.getIsSelected()`) — needs row selection model setup

**Decision:** Defer these — DnD event simulation is heavy; remaining branches have low value relative to setup cost.

### ⚠ T3 — Qodo Cover retry with gpt-4o + custom instructions — STILL FAILED

Target: `src/lib/queries/admin-dashboard-feed.ts` (22 uncovered, simpler than action files).

Configuration:
- Model: `gpt-4o` (vs `gpt-4o-mini` in Wave 5)
- Custom `--additional-instructions` showing the project's mock pattern
- 3 iterations

Result:
- **0 tests added**, file unchanged.
- Every generated test failed at the mock layer:
  - "unexpected table applications" — model couldn't see all tables in the mock factory
  - "returned non-empty array instead of empty" — model misunderstood error handling flow
- **Cost:** 95k input + 3.3k output tokens = ~$0.27.

**Verdict:** Qodo Cover is not viable for this codebase regardless of model. The shared `vi.mock` factory pattern (where supabase queries are routed through one mock chain that knows about specific tables) requires the LLM to read across the entire test file's mock setup, which it consistently fails to do.

**Possible future fixes (NOT recommended in next wave):**
1. Refactor mocks into per-table helper functions the LLM can extend.
2. Use Anthropic Claude as the model (`--model "claude-sonnet-4-6"`) — possibly better at large-context mock reading.
3. Switch to a different test-generation tool that targets Vitest specifically.

## Cumulative progress (Waves 1-6)

| Wave | Strategy | Branches gained |
|---|---|---|
| 1 | Selector extraction | ~24 |
| 2 | Pure gates + formatActivitySummary | ~62 |
| 3 | More selectors (signatures, directory-card, sheets, transactions) | ~42 |
| 4 | Render tests (directory-profile-card) + 2 email templates | ~62 |
| 5 | 4 more email templates | ~40 |
| 6 | formatRole switch + data-table render tests | ~14 |
| **Total** | | **~244** |

**Cumulative branch coverage:** 78.19% → **80.64%** (+2.45pp this session set)

## Strategic Recommendation for Wave 7+

After two failed Qodo Cover trials, **abandon Path B** for this codebase. The remaining ~636 branches needed for 88% should come from:

| Path | Files | Estimated yield |
|---|---|---|
| C: render tests | profile-form, shelter-wizard, sign-dialog interactions, transactions-table interactions | ~150 branches |
| C: render tests | remaining email templates, components/admin/* | ~80 branches |
| Targeted vi.mock tests on action files (manual) | shifts/actions, shelter/actions, accounts/actions | ~150 branches |
| API route tests | admin/members/[id]/route, member/playa/* | ~100 branches |
| A: selective `/* v8 ignore */` | audit-log error guards, post-success defensive checks | ~100 (denominator drop) |
| **Total est.** | | **~580 branches → ~87%** |

**Realistic target after 4-5 more waves: 87-88%.** True 100% requires aggressive `/* v8 ignore */` use which conflicts with the project's "never silently swallow errors" philosophy.
