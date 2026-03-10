# Fix PR #11 Review Comments Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fix the failing CI lint check and all 6 Copilot inline review comments on PR #11 (perf/nextjs-optimization).

**Architecture:** Two categories of fixes — (1) Biome formatting/lint errors that block CI, and (2) logic/config fixes from Copilot review. No new features; changes are surgical.

**Tech Stack:** Biome (lint/format), Next.js config, Vitest tests, TypeScript

---

## Background

PR #11 has one failing CI check: **Lint & Type Check** (7 Biome errors, 8 warnings).
Copilot left 6 inline comments — 4 need code changes, 2 are informational.

### Biome errors to fix

| File | Error type | Action |
|------|-----------|--------|
| `src/app/(portal)/admin/applications/page.tsx` | format + 3× `noArrayIndexKey` | format auto-fix + biome-ignore comments |
| `src/app/(portal)/admin/dashboard/page.tsx` | 1× `noArrayIndexKey` | biome-ignore comment |
| `src/app/(portal)/member/dashboard/page.tsx` | 3× `noArrayIndexKey` | biome-ignore comments |
| `src/app/(public)/apply/blocks/signup-email-form.tsx` | format | auto-fix |
| `src/app/(public)/apply/components/email-gate.tsx` | format | auto-fix |
| `src/app/(public)/apply/status/page.tsx` | format | auto-fix |
| `src/lib/drizzle/schema/relations.ts` | format + organizeImports | auto-fix |
| `src/lib/drizzle/schema/schema.ts` | format | auto-fix |
| `src/lib/gates/plan-limits.property.test.ts` | `noUnusedImports` | auto-fix |

### Copilot comments to fix

| Comment | Action |
|---------|--------|
| `next.config.mjs:14` — `productionBrowserSourceMaps: true` exposes `.map` files publicly | Remove it; Sentry already uploads maps via `widenClientFileUpload: true` |
| `migrations/008` + `migrations/009` — use CONCURRENTLY | Informational only — migrations already applied, comments in files explain this. No action. |
| `src/lib/onboarding/progress.ts:106` — missing org returns empty checklist | Return `dismissed: true` instead of `dismissed: false` |
| `src/lib/drizzle/schema/relations.ts:6` — tab indentation | Fixed by `biome check --write` in Task 1 |
| `src/app/layout.tsx:58` — preconnect hints missing | Preconnects were reverted (next/font self-hosts). Update PR description only. |

---

### Task 1: Fix Biome errors (CI blocker)

**Files:**
- Modify: `src/app/(portal)/admin/applications/page.tsx`
- Modify: `src/app/(portal)/admin/dashboard/page.tsx`
- Modify: `src/app/(portal)/member/dashboard/page.tsx`
- Modify (auto): `src/lib/drizzle/schema/relations.ts`, `schema.ts`, apply pages, test file

**Step 1: Auto-fix all formatting and fixable lint issues**

```bash
cd "$(git rev-parse --show-toplevel)"
npx biome check --write
```

Expected: Fixes format errors in `relations.ts`, `schema.ts`, 3 apply pages, and the unused import in `plan-limits.property.test.ts`. The `noArrayIndexKey` errors in dashboard/applications pages will remain — those need manual suppressions.

**Step 2: Verify remaining errors**

```bash
npx biome check 2>&1 | grep "noArrayIndexKey"
```

Expected output (7 lines):
```
src/app/(portal)/admin/applications/page.tsx:142:47 lint/suspicious/noArrayIndexKey
src/app/(portal)/admin/applications/page.tsx:148:45 lint/suspicious/noArrayIndexKey
src/app/(portal)/admin/applications/page.tsx:152:54 lint/suspicious/noArrayIndexKey
src/app/(portal)/admin/dashboard/page.tsx:20:36 lint/suspicious/noArrayIndexKey
src/app/(portal)/member/dashboard/page.tsx:32:36 lint/suspicious/noArrayIndexKey
src/app/(portal)/member/dashboard/page.tsx:51:38 lint/suspicious/noArrayIndexKey
src/app/(portal)/member/dashboard/page.tsx:74:47 lint/suspicious/noArrayIndexKey
```

**Step 3: Add biome-ignore suppressions to skeleton loaders**

These are all inside `Array.from({ length: N }).map((_, i) => ...)` skeleton placeholder elements. Using array index is correct here — skeleton items have no identity, they're static UI placeholders that never reorder.

For each `.map((_, i) =>` line flagged, add a `// biome-ignore` comment on the line above the `.map(`:

Pattern to find and fix (repeat for each occurrence):

In `src/app/(portal)/admin/applications/page.tsx` — find these three `.map` calls and add suppression above each:

```tsx
// Line ~141 area:
// biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
{Array.from({ length: 6 }).map((_, i) => (
  <div key={`badge-skeleton-${i}`} ...

// Line ~147 area:
// biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
{Array.from({ length: 3 }).map((_, i) => (
  <div key={`group-skeleton-${i}`} ...

// Line ~151 area:
// biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
{Array.from({ length: 3 }).map((_, j) => (
  <div key={`row-skeleton-${i}-${j}`} ...
```

In `src/app/(portal)/admin/dashboard/page.tsx` — find the one `.map` call (line ~20, inside `StatsSkeleton`):

```tsx
// biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
{Array.from({ length: 8 }).map((_, i) => (
  <div key={`stat-skeleton-${i}`} ...
```

In `src/app/(portal)/member/dashboard/page.tsx` — find three `.map` calls (lines ~32, ~51, ~74, inside `CardsSkeleton`, `MeetingsSkeleton`, `ReadinessSkeleton`):

```tsx
// biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
{Array.from({ length: 3 }).map((_, i) => (
  <div key={`card-skeleton-${i}`} ...

// biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
{Array.from({ length: 2 }).map((_, i) => (
  <div
    key={`meeting-skeleton-${i}`} ...

// biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
{Array.from({ length: 4 }).map((_, i) => (
  <div key={`readiness-skeleton-${i}`} ...
```

**Step 4: Verify Biome passes**

```bash
npx biome check 2>&1 | tail -5
```

Expected:
```
Checked 938 files in Xms. No fixes applied.
Found 0 errors.
Found 0 warnings.
```

If any errors remain, fix them before continuing.

**Step 5: Run unit tests to confirm no regressions**

```bash
pnpm test --run
```

Expected: All tests pass (2134 passing).

**Step 6: Commit**

```bash
git add src/app/\(portal\)/admin/applications/page.tsx \
  src/app/\(portal\)/admin/dashboard/page.tsx \
  src/app/\(portal\)/member/dashboard/page.tsx \
  src/app/\(public\)/apply/blocks/signup-email-form.tsx \
  src/app/\(public\)/apply/components/email-gate.tsx \
  src/app/\(public\)/apply/status/page.tsx \
  src/lib/drizzle/schema/relations.ts \
  src/lib/drizzle/schema/schema.ts \
  src/lib/gates/plan-limits.property.test.ts
git commit -m "fix(lint): resolve Biome format errors and suppress noArrayIndexKey in skeleton loaders"
```

---

### Task 2: Fix Copilot review comments

**Files:**
- Modify: `next.config.mjs`
- Modify: `src/lib/onboarding/progress.ts`
- Modify: `src/lib/onboarding/progress.test.ts`

**Step 1: Write a failing test for the org-not-found case**

Open `src/lib/onboarding/progress.test.ts`. The existing tests only cover `getOnboardingItems` (the pure function). We need to add a test for `getOnboardingProgress` when the org doesn't exist in the DB.

Add this test at the end of the file (after the existing `describe` block):

```ts
import { describe, expect, it, vi } from "vitest";
import { db } from "@/lib/drizzle";
import { getOnboardingProgress } from "./progress";

// Add at the end of the file, as a new describe block:
describe("getOnboardingProgress", () => {
  it("returns dismissed: true when org is not found", async () => {
    vi.mock("@/lib/drizzle", () => ({
      db: {
        query: {
          organizations: {
            findFirst: vi.fn().mockResolvedValue(null),
          },
        },
      },
    }));

    const result = await getOnboardingProgress("nonexistent-org-id");

    expect(result).toEqual({ items: [], allComplete: false, dismissed: true });
  });
});
```

Note on test structure: `progress.test.ts` doesn't currently mock the `db` module — read the file to understand the existing mock patterns before adding. Look at how other tests in `src/lib/` mock the db (e.g. `src/lib/auth/portal.test.ts`) to match the pattern.

**Step 2: Run the test to verify it fails**

```bash
pnpm test --run src/lib/onboarding/progress.test.ts
```

Expected: The new test fails with `Expected { ..., dismissed: true }` but received `{ ..., dismissed: false }`.

**Step 3: Fix `progress.ts` — return `dismissed: true` when org not found**

In `src/lib/onboarding/progress.ts` around line 105, change:

```ts
// Before:
return { items: [], allComplete: false, dismissed: false };

// After:
return { items: [], allComplete: false, dismissed: true };
```

Rationale: When the org doesn't exist (data error), silently hiding the onboarding card is better than showing an empty "0 of 0 complete" state. `dismissed: true` causes the UI to skip rendering the checklist.

**Step 4: Run the test to verify it passes**

```bash
pnpm test --run src/lib/onboarding/progress.test.ts
```

Expected: All tests pass.

**Step 5: Remove `productionBrowserSourceMaps` from next.config.mjs**

In `next.config.mjs`, remove line 14:

```diff
- productionBrowserSourceMaps: true,
```

Rationale: Sentry is already configured with `widenClientFileUpload: true` in the Sentry config block, which uploads source maps to Sentry at build time. Keeping `productionBrowserSourceMaps: true` additionally serves raw `.map` files at `/_next/static/.../*.map`, publicly exposing the application source. The Sentry upload is sufficient for readable stack traces without public exposure.

**Step 6: Run full test suite**

```bash
pnpm test --run
```

Expected: All tests pass.

**Step 7: Commit**

```bash
git add src/lib/onboarding/progress.ts src/lib/onboarding/progress.test.ts next.config.mjs
git commit -m "fix(review): return dismissed:true for missing org, remove public source maps"
```

**Step 8: Update PR description**

The PR description mentions "Preconnect hints: Added `<link rel=\"preconnect\">` for fonts.googleapis.com + fonts.gstatic.com". These were added and then reverted in commit `fed1b09` (because next/font self-hosts fonts; the browser never contacts those origins).

Update the PR body:
```bash
gh pr edit 11 --body "$(cat <<'EOF'
## Summary

- **Font loading**: Deferred \`preload\` for 10 non-critical fonts — only Inter + Geist Mono preload on first paint, reducing initial font requests from 12 to 2
- **Font display**: Added \`display: swap\` to all 12 font declarations (prevents FOIT)
- **Sentry source maps**: Configured Sentry source map upload for readable browser stack traces — source maps are uploaded to Sentry but not served publicly
- **Streaming SSR**: Extracted dashboard sections into deferred async Server Components behind \`<Suspense>\`, removing blocking page-level fetches
- **Error handling**: All 10 dashboard sections wrapped in try-catch; script components have \`onError\` handlers
- **Schema fixes**: Repaired db:pull artifacts (malformed \`default()\` values, invalid \`tsvector\` import, missing \`orgId\` on 5 views) — build was silently failing behind Turbopack cache
- **Bundle analysis**: Identified \`react-doc-viewer\` (149kB gzip) and \`@tiptap/react\` (112kB gzip) as top lazy-load candidates for a follow-up PR
- **DB indexes**: Dropped 3 redundant indexes duplicating unique constraints; added 38 missing FK indexes to prevent sequential scans on joins
- **Docs**: Lighthouse audit guide, per-fix docs, bundle analysis findings, Neon DB index plan, product marketing context

## Test plan

- [ ] \`pnpm run build\` passes clean (181 static pages, no errors)
- [ ] Admin dashboard loads — onboarding checklist/success alert still renders correctly
- [ ] Font switching in preferences still works for all 12 fonts
- [ ] Verify only 2 font \`<link rel="preload">\` tags in production HTML \`<head>\` (Inter + Geist Mono)
- [ ] Sentry errors in production show readable stack traces (verify in Sentry dashboard)
EOF
)"
```

---

## Verification Checklist

- [ ] `npx biome check` exits 0 (no errors, no warnings)
- [ ] `pnpm test --run` passes (2134 tests)
- [ ] `getOnboardingProgress` returns `dismissed: true` when org not found
- [ ] `productionBrowserSourceMaps` removed from `next.config.mjs`
- [ ] PR description updated (preconnect mention removed)
- [ ] Push to remote to re-trigger CI

**Push command:**
```bash
git push
```
