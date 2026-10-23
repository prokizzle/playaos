# Comprehensive Code Review — 2026-02-25

**Target:** `src/` (React/Next.js app)  
**Skill:** comprehensive-review-full-review  
**Framework:** React / Next.js App Router

---

## Executive Summary

- **Build:** ✅ Passes  
- **Unit tests:** ✅ 2,348 tests, 124 files — all passing  
- **Lint (Biome):** ⚠️ 17 errors, 9 warnings — CI will fail on `npx biome check src/`  
- **Architecture:** Clear portal/public/api layout; centralized cache invalidation; consistent server-action and API patterns  
- **Security:** API routes use Zod validation; auth/error patterns applied; no hardcoded secrets in source  
- **Docs:** ADRs, glossary, runbook, and many design/plan docs present

No **P0 (Critical)** issues identified. Address **P1** (Biome + minor fixes) before next release; **P2/P3** can be scheduled in backlog.

---

## Phase 1: Code Quality & Architecture

### Quality

- **Static analysis:** TypeScript build succeeds. Biome reports 17 errors and 9 warnings across `src/`.
- **Recurring issues:**
  - Unused variables (e.g. `isAttendingThisYear` in `member/layout.tsx`).
  - Unused function parameters (e.g. `(table)` in Drizzle schema policy callbacks, `one` in `listingsRelations`).
  - Ineffective biome-ignore comments (e.g. in `profile.types.ts`, `route.test.ts`).
  - Forbidden non-null assertion in test (`instrumentation-client.test.ts`: `config.beforeSend!`).
- **Refactor opportunities:** Prefer `_param` or remove unused params; fix or remove ineffective suppressions; replace `!` with proper null checks in tests.

### Architecture

- **Layout:** `(portal)/admin/*`, `(portal)/member/*`, `(public)/*`, `api/*` with clear route tree; middleware for auth.
- **Patterns:** Server actions use `withErrorHandling()` and `Result<T>`; `requireAuth()`; Supabase `unwrap()`/`unwrapMutation()`. Component–action decoupling (actions passed as props) is used.
- **Cache:** All `revalidatePath` usage centralized in `src/lib/cache/invalidate.ts` (no direct `revalidatePath` elsewhere in app code).
- **Data:** Supabase for auth/CRUD/RLS; Drizzle for complex queries in admin/server. Query helpers in `@/lib/queries`.

---

## Phase 2: Security & Performance

### Security

- **API validation:** Many API routes use Zod (`safeParse`/schema) for request bodies; webhooks use signature validation per project rules.
- **Auth:** `requireAuth()` and role checks in server actions; RLS and policies on Supabase tables (e.g. device tokens, admin Google tokens).
- **Secrets:** No hardcoded API keys or secrets in `src/`; token references are schema/DB column names.
- **Recommendation:** Keep validating all JSON bodies with Zod and using centralized error types (`ApiError`, etc.).

### Performance

- **Build:** Successful; route tree shows many dynamic routes; static where appropriate.
- **Caching:** Centralized invalidation; Storyblok uses `unstable_cache` with TTL for email content.
- **DB:** Drizzle used for heavier queries; Supabase client for standard CRUD. No obvious N+1 or missing indexes identified in this pass.

---

## Phase 3: Testing & Documentation

### Testing

- **Coverage:** 124 test files, 2,348 tests, all passing.
- **Spread:** Unit tests for API routes, server actions, lib (contracts, email, errors, cache, Storyblok, etc.), hooks, and components.
- **Quality:** Vitest + Testing Library; mocks for Supabase and actions; contract-style tests in `lib/contracts`.

### Documentation

- **ADRs:** e.g. Result type + withErrorHandling (001), Supabase RLS/auth (002), migration rollback (003).
- **Docs:** Glossary, runbook, env/setup (e.g. Storyblok, Supabase local), plans and design docs in `docs/plans/`, audits in `docs/audits/`.
- **In-code:** JSDoc and types present; workspace rules discourage ticket/PR refs in comments.

---

## Phase 4: Best Practices & CI/CD

### Framework & Conventions

- **Next.js:** App Router; Server Components by default; `"use client"` where needed.
- **React:** Functional components; hooks order and patterns align with workspace rules.
- **Style:** Biome (2 spaces, 120 cols, etc.); Tailwind + DaisyUI; `cn()` for class names; design tokens preferred over hardcoded values.
- **Imports:** Organized (external → internal → relative); `@/*` path aliases.

### CI/CD

- **Workflows:** `.github/workflows/test.yml` on push/PR to `main`: unit tests, `npx biome check src/`, type check via `pnpm run build`.
- **Issue:** Current Biome errors and warnings will fail the lint job. Fixing Biome (and optionally applying `--write`) is required for green CI.

---

## Consolidated Findings by Priority

### P0 — Critical (Must fix immediately)

- None identified.

### P1 — High (Fix before next release)

1. **Biome lint:** Resolve 17 errors and 9 warnings so `npx biome check src/` passes and CI stays green.
2. **Unused variable:** Remove or use `isAttendingThisYear` in `src/app/(portal)/member/layout.tsx` (or prefix with `_` if intentionally unused).
3. **Test quality:** Replace non-null assertion in `src/instrumentation-client.test.ts` (`config.beforeSend!`) with a proper null check or type guard.

### P2 — Medium (Plan for next sprint)

1. **Unused parameters:** In Drizzle schema and relations, use `_table` / `_one` where params are intentionally unused, or remove if safe.
2. **Suppressions:** Remove or correct ineffective `biome-ignore` comments in `profile.types.ts`, `route.test.ts`, and any others.
3. **Formatting:** Address any remaining Biome formatting diagnostics (e.g. in generated or touched files) so the codebase is consistently formatted.

### P3 — Low (Backlog)

1. **Documentation:** Keep ADRs and runbook in sync with cache invalidation and error-handling changes.
2. **Component size:** Monitor component size and hook counts per `web-standards.mdc` (e.g. &lt; 150 lines, &lt; 4 useState where possible).

---

## Success Criteria (from skill)

| Criterion | Status |
|-----------|--------|
| Critical security issues identified/documented | ✅ None found; patterns in place |
| Performance bottlenecks profiled | ✅ No major issues in this pass |
| Test coverage gaps mapped | ✅ Strong coverage; 2,348 tests passing |
| Architecture risks assessed | ✅ Layout and patterns are clear |
| Documentation reflects implementation | ✅ ADRs and docs present |
| Framework best practices | ✅ Aligned with workspace rules |
| CI/CD supports safe deployment | ⚠️ Blocked by Biome until lint passes |
| Actionable feedback | ✅ This report |
| Prioritized action plan | ✅ P0–P3 above |

---

## Recommended Next Steps

1. Run `npx biome check src/ --write` (or fix manually) and fix any remaining errors so CI passes.
2. Fix P1 items (unused variable, test non-null assertion).
3. In a follow-up PR, address P2 (unused params, suppressions, formatting) and optionally add or update tests for any new or high-risk paths.
