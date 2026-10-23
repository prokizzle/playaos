# Wave 5 Execution Results

**Date:** 2026-04-28
**Branch coverage:** 80.00% → **80.48%** (+0.48pp; +40 branches)

## What was executed

Per the plan at `2026-04-28-coverage-wave5-qodo-cover.md`, abbreviated to fit one session:

### ✅ Day 2 (Path C) — Email template render tests (4 of 5)

| File | Before | After | Tests added |
|---|---|---|---|
| `chat-group-invitation.tsx` | 15 uncovered | 0 | 15 |
| `interview-confirmation.tsx` | 12 uncovered | 1 | 15 |
| `interview-cancellation.tsx` | 11 uncovered | 1 | 13 |
| `shift-assignment-notification.tsx` | 12 uncovered | 8 | 17 |
| **Total** | **50 uncovered** | **10** | **60 tests** |

**Net branches gained: 40.** All 60 tests pass. The 8 remaining uncovered branches in `shift-assignment-notification.tsx` are mostly the `formatRole()` switch's less-common cases (`fluffer`, `water`, `pump_trucks`, `placement`, `power_hookup`, `burn_barrel`, `compost_recycling`).

**Lesson:** React Email's HTML output splits interpolated text with `<!-- -->` comments (e.g. `Hi <!-- -->Waffle<!-- -->`). Use regex `toMatch(/Hi.*Waffle/)` instead of `toContain("Hi Waffle")` for any text containing JSX expressions.

### ⚠ Day 1 (Path B) — Qodo Cover trial — INCONCLUSIVE

**Setup challenges:**
- Qodo Cover requires Python <3.13 (we had 3.14). Solved by installing 3.12 via `mise`.
- Used `gpt-4o-mini` for cost control (~$0.03 estimated per file).

**Result on `src/app/(portal)/admin/shifts/actions.ts`:**
- 3 iterations × ~5 candidate tests each = ~15 tests generated
- **0 tests passed** — every generated test failed with `eq is not a function` errors
- The LLM couldn't reproduce the chained Supabase mock pattern: `vi.mocked(createClient).mockResolvedValue({ from: ... select: ... eq: ... eq: ... maybeSingle: ... })`
- Cost: 195k input tokens, 1.7k output tokens — ~$0.05

**Tool quirk:** Qodo Cover reports its "coverage" using Cobertura's statement coverage, not branch coverage. It claimed 99.13% on the file but our branch coverage tracking shows 81% covered.

**Recommendations for retry:**
1. **Use a more capable model** — `gpt-4o` or `claude-sonnet-4-6` cost 10-30× more but should reproduce mock chains. Budget ~$0.50-$1.00 per file.
2. **Add `--additional-instructions`** with a snippet showing the project's mock pattern. Example:

   ```text
   --additional-instructions "When mocking Supabase, use the pattern: const mockChain = { eq: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: null, error: null }) }; vi.mocked(createClient).mockResolvedValue({ from: vi.fn().mockReturnValue(mockChain) })"
   ```

3. **Try simpler files first** — `lib/queries/*.ts` files have less chained mocking than `actions.ts` files.

**Decision:** Defer Qodo Cover for Wave 6. The ROI on Path C (render tests) is proven and predictable; Path B needs more setup investment.

### ❌ Day 3-6 — Not attempted (out of session scope)

Remaining work:
- Day 4: Render tests for `data-table.tsx`, `sign-dialog.tsx` interaction handlers, `transactions-table.tsx`
- Day 5: `/* v8 ignore next */` audit
- Day 3: Qodo Cover on API routes/webhooks (after retry strategy)

## Cumulative progress (Waves 1-5)

| Wave | Strategy | Branches gained | Cumulative branches |
|---|---|---|---|
| 1 | Selector extraction | ~24 | 6437 |
| 2 | Pure gates + formatActivitySummary | ~62 | 6499 |
| 3 | More selectors (signatures, directory-card, sheets, transactions) | ~42 | 6541 |
| 4 | Render tests + email templates | ~62 | 6695 |
| 5 | 4 more email templates | ~40 | 6735 |
| **Total covered** | | **~230** | **6735 / 8369** |

**Branches still uncovered: 1634** to reach 100%, **~635** to reach 88%.

## Recommended Wave 6

1. Apply `gpt-4o` model + targeted instructions to Qodo Cover for 1 action file as proof-of-concept (~$1 cost).
2. If Qodo retry succeeds: batch-run on 6-7 highest-value action files (~$5-10 total).
3. Render tests for `data-table.tsx` and `transactions-table.tsx` interaction branches.
4. Selective `/* v8 ignore next -- @preserve */` on truly defensive audit-log error guards (target 30-50 ignores).

**Realistic Wave 6 outcome:** 80.48% → ~84-86% branch coverage.

## Files written this wave

- `src/lib/email/templates/chat-group-invitation.test.tsx` (15 tests)
- `src/lib/email/templates/shift-assignment-notification.test.tsx` (17 tests)
- `src/lib/email/templates/interview-confirmation.test.tsx` (15 tests)
- `src/lib/email/templates/interview-cancellation.test.tsx` (13 tests)
- `coverage/ratchet.json` (updated)
- `docs/superpowers/plans/2026-04-28-coverage-wave5-results.md` (this file)
