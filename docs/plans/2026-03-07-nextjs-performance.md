# Next.js Performance Optimization — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Improve Core Web Vitals (LCP, TTFB, INP) by adding Suspense streaming, scoping third-party scripts, removing unnecessary client directives, and optimizing fonts.

**Architecture:** Refactor the admin dashboard into async sub-components wrapped in Suspense for streaming. Move Givebutter/OneSignal scripts from the root layout to the pages that need them using `next/script`. Convert presentational client components to Server Components.

**Tech Stack:** Next.js App Router, React Suspense, `next/script`, `next/font/google`, Vitest.

---

## Conventions

- **Lint:** `npx biome check --write` to auto-fix. 2 spaces, double quotes, semicolons, 120 cols.
- **Testing:** Vitest with `vi.mock`, `vi.fn`. Tests live next to source files.
- **Components:** Default to Server Components. Only add `"use client"` when necessary (hooks, event handlers, browser APIs).
- **Imports:** `@/*` path aliases. Named exports preferred.
- **Commit style:** Conventional Commits: `perf:`, `refactor:`, `fix:`.

---

### Task 1: Add Suspense boundaries to Admin Dashboard

This is the highest-impact change. The dashboard page runs 15+ DB queries serially before sending any HTML. By splitting data fetching into async sub-components wrapped in Suspense, Next.js can stream the page shell immediately while sections load independently.

**Files:**
- Modify: `src/app/(portal)/admin/dashboard/page.tsx`
- Create: `src/app/(portal)/admin/dashboard/sections/dashboard-stats.tsx`
- Create: `src/app/(portal)/admin/dashboard/sections/liability-section.tsx`
- Create: `src/app/(portal)/admin/dashboard/sections/shift-gap-section.tsx`
- Create: `src/app/(portal)/admin/dashboard/sections/unpaid-section.tsx`
- Create: `src/app/(portal)/admin/dashboard/sections/recent-apps-section.tsx`

**Step 1: Create `dashboard-stats.tsx`**

Extract the stats queries (headcount, pending apps, dues, documents, shifts) into an async Server Component. Run them in `Promise.all` for parallelism. This should contain:
- Member count query (profiles where status=active, role=member)
- Admin count query (profiles where status=active, role IN admin/super_admin)
- Pending applications count query
- Dues summary query
- Document signature counts query
- Upcoming shifts count query

Then compute `totalHeadcount`, `totalCollected`, `documentCompletion`, and render `<AdminStats stats={...} />`.

Set `unpaidMembers: 0` in stats since that data loads separately in UnpaidSection.

**Step 2: Create `liability-section.tsx`**

Extract lines 128-227 from dashboard `page.tsx`. The component should:
- Call `requireOrgContext()` for orgId
- Query `memberCampYears` for arriving members (next 2 days)
- Early return `null` if no arriving members
- Parallel-fetch `profiles` and `documents` for arriving users
- Query `documentSignatures` for those members
- Build `liabilityAlerts` array
- Return `<LiabilityAlerts alerts={liabilityAlerts} />` or `null`

**Step 3: Create `shift-gap-section.tsx`**

Extract lines 229-299 from dashboard `page.tsx`. The component should:
- Call `requireOrgContext()` for orgId
- Query `memberCampYears` with dates, join with profiles, check `shiftSignups`
- Build `shiftGapMembers` array
- Return `<ShiftGapMembers members={shiftGapMembers} />` or `null`

**Step 4: Create `unpaid-section.tsx`**

Extract lines 69-80 from dashboard `page.tsx`. The component should:
- Call `requireOrgContext()` for orgId
- Query `memberDuesStatus` where `hasPaidBaseDues = false`
- Return `<UnpaidMembers members={...} actions={{ sendNudge, sendBulkNudge }} />` or `null`
- Import `sendPaymentNudge` and `sendBulkPaymentNudge` from `../dues/actions`

**Step 5: Create `recent-apps-section.tsx`**

Extract lines 117-126 from dashboard `page.tsx`. The component should:
- Call `requireOrgContext()` for orgId
- Query recent applications with profile relation
- Render the recent applications list with status badges and "View all" link
- Wrap in `<SectionCard title="Recent Applications">`

**Step 6: Rewrite `page.tsx` with Suspense boundaries**

The main page becomes thin:
- Keep: heading, onboarding checklist (lightweight query)
- Wrap each section in `<Suspense fallback={<SectionSkeleton />}>`
- Create `SectionSkeleton` and `StatsSkeleton` inline components for loading states
- Keep Quick Actions section inline (static, no data fetching)
- Keep `<OneSignalSubscribe />` at the bottom

Structure:
```
<h1>Admin Dashboard</h1>
<OnboardingChecklist /> (if needed)
<Suspense fallback={<StatsSkeleton />}><DashboardStats /></Suspense>
<Suspense fallback={<SectionSkeleton />}><LiabilitySection /></Suspense>
<Suspense fallback={<SectionSkeleton />}><ShiftGapSection /></Suspense>
<Suspense fallback={<SectionSkeleton />}><UnpaidSection /></Suspense>
<grid>
  <Suspense fallback={<SectionSkeleton />}><RecentAppsSection /></Suspense>
  <QuickActions /> (static)
</grid>
<OneSignalSubscribe />
```

**Step 7: Verify it builds**

Run: `pnpm run build`
Expected: Build succeeds.

**Step 8: Commit**

```bash
git add src/app/\(portal\)/admin/dashboard/
git commit -m "perf: add Suspense streaming to admin dashboard"
```

---

### Task 2: Scope Givebutter script to payment pages

The Givebutter SDK (~50KB) is loaded on every page via the root layout `<head>` but only used on 3 pages: `/member/pay-dues`, `/member/pay-rv-fees`, and `/checkout`. Move it to load only where needed using `next/script`.

**Files:**
- Modify: `src/app/layout.tsx:80-81` (remove Givebutter script tag and comment)
- Modify: `src/components/payments/givebutter-widget.tsx` (add Script import to co-load SDK)

**Step 1: Remove Givebutter script from root layout**

In `src/app/layout.tsx`, remove these two lines from `<head>`:
```
{/* Givebutter donation widget */}
<script async src="https://widgets.givebutter.com/latest.umd.cjs?acct=1ITc0Ov3e6ILK2L5&p=other" />
```

**Step 2: Add `next/script` to GivebutterWidget component**

In `src/components/payments/givebutter-widget.tsx`, add `import Script from "next/script"` and render a `<Script>` tag alongside the widget:

```tsx
<Script
  src="https://widgets.givebutter.com/latest.umd.cjs?acct=1ITc0Ov3e6ILK2L5&p=other"
  strategy="lazyOnload"
/>
```

Place this inside the fragment, before the existing `<style>` block. The `strategy="lazyOnload"` ensures it loads after everything else — appropriate since the widget initializes asynchronously anyway.

Note: The existing `dangerouslySetInnerHTML` usage is pre-existing and sanitized — do not change it.

**Step 3: Verify build**

Run: `pnpm run build`
Expected: Build succeeds.

**Step 4: Commit**

```bash
git add src/app/layout.tsx src/components/payments/givebutter-widget.tsx
git commit -m "perf: scope Givebutter SDK to payment pages only"
```

---

### Task 3: Scope OneSignal script with `next/script`

The OneSignal SDK script tag is in the root layout `<head>` but only initializes in production. Move it to `next/script` with `strategy="afterInteractive"` and co-locate it with the init component.

**Files:**
- Modify: `src/app/layout.tsx:82-83` (remove OneSignal script tag and comment)
- Modify: `src/components/onesignal-init.tsx` (load SDK via next/script, use onLoad callback)

**Step 1: Remove OneSignal script from root layout**

In `src/app/layout.tsx`, remove:
```
{/* OneSignal push notifications SDK */}
<script src="https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js" defer />
```

After removing both Givebutter and OneSignal scripts, the `<head>` block should only contain:
```tsx
<head>
  <ThemeBootScript />
</head>
```

**Step 2: Rewrite OneSignalInit to load its own SDK**

Replace the `useEffect` approach with `next/script`'s `onLoad` callback:

```tsx
"use client";

import Script from "next/script";
import { useCallback } from "react";

import { logError } from "@/lib/errors/logger";

declare global {
  interface Window {
    OneSignalDeferred?: Array<(OneSignal: { init: (config: { appId: string }) => Promise<void> }) => Promise<void>>;
  }
}

const appId = process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID;
const isProduction = process.env.NODE_ENV === "production";

export function OneSignalInit() {
  const handleLoad = useCallback(() => {
    if (!appId) return;
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      try {
        await OneSignal.init({ appId });
      } catch (error) {
        logError(error, { action: "OneSignal.init" });
      }
    });
  }, []);

  if (!appId || !isProduction) return null;

  return (
    <Script
      src="https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js"
      strategy="afterInteractive"
      onLoad={handleLoad}
    />
  );
}
```

**Step 3: Verify build and tests**

Run: `pnpm run build && pnpm test -- src/instrumentation-client.test.ts`
Expected: Build succeeds, tests pass.

**Step 4: Commit**

```bash
git add src/app/layout.tsx src/components/onesignal-init.tsx
git commit -m "perf: load OneSignal SDK via next/script instead of global script tag"
```

---

### Task 4: Remove unnecessary `"use client"` from landing blocks

These components are purely presentational — no hooks, no event handlers, no browser APIs. Removing the client directive means they render on the server and don't add to client JS bundle.

**Files:**
- Modify: `src/app/(external)/blocks/landing-hero.tsx:1` (remove `"use client";`)
- Modify: `src/app/(external)/blocks/landing-sections.tsx:1` (remove `"use client";`)

**Step 1: Remove `"use client"` from both files**

Delete line 1 (`"use client";`) from each file.

Verification checklist for `landing-hero.tsx`:
- Uses `Image` (next/image) — works in Server Components
- Uses `Link` (next/link) — works in Server Components
- No hooks, no useState, no useEffect
- No onClick or other event handlers
- Safe to convert

Verification checklist for `landing-sections.tsx`:
- Just maps over sections and renders child components
- No hooks, no state, no event handlers
- Safe to convert

**Step 2: Verify build**

Run: `pnpm run build`
Expected: Build succeeds. If the parent renders these via client boundary, they'll still work — Server Components can be children of Client Components when passed as props.

**Step 3: Commit**

```bash
git add src/app/\(external\)/blocks/landing-hero.tsx src/app/\(external\)/blocks/landing-sections.tsx
git commit -m "perf: convert landing blocks to Server Components"
```

---

### Task 5: Add `display: 'swap'` to all fonts

Several fonts in the registry are missing `display: 'swap'`, which can cause invisible text during font loading (FOIT). Adding `display: 'swap'` ensures text is visible immediately with a fallback font.

**Files:**
- Modify: `src/lib/fonts/registry.ts`

**Step 1: Add `display: "swap"` to every font constructor**

Add `display: "swap"` to each of the 12 font definitions. Example for `inter`:

```typescript
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});
```

Apply to: `Inter`, `Plus_Jakarta_Sans`, `Roboto`, `Geist`, `Poppins`, `Outfit`, `Geist_Mono`, `DM_Sans`, `Nunito`, `Gabriela`, `Manrope`, `Great_Vibes`.

**Step 2: Verify build**

Run: `pnpm run build`
Expected: Build succeeds.

**Step 3: Commit**

```bash
git add src/lib/fonts/registry.ts
git commit -m "perf: add display swap to all Google Fonts for faster text rendering"
```

---

### Task 6: Add Suspense to Applications page

The applications page runs two async queries in `Promise.all` before streaming any HTML.

**Files:**
- Modify: `src/app/(portal)/admin/applications/page.tsx`

**Step 1: Extract data-fetching into inner async component**

Create an `ApplicationsContent` async function component inside the same file (or a separate file) that receives the parsed search params and handles all data fetching + rendering.

The outer `ApplicationsPage` component renders:
- The page heading (static, immediate)
- `<Suspense fallback={<skeleton>}>` wrapping `<ApplicationsContent>`

The skeleton should be a simple animated placeholder:
```tsx
<div className="animate-pulse space-y-4">
  <div className="h-12 rounded-lg bg-base-200" />
  <div className="h-64 rounded-lg bg-base-200" />
</div>
```

**Step 2: Verify build**

Run: `pnpm run build`
Expected: Build succeeds.

**Step 3: Commit**

```bash
git add src/app/\(portal\)/admin/applications/page.tsx
git commit -m "perf: add Suspense streaming to applications page"
```

---

### Task 7: Final verification

**Step 1: Run full build**

Run: `pnpm run build`
Expected: Build succeeds with no errors.

**Step 2: Run tests**

Run: `pnpm test`
Expected: All tests pass (same baseline — 2109+ passing).

**Step 3: Run lint**

Run: `npx biome check`
Expected: No new errors.

**Step 4: Commit any remaining fixes**

```bash
git add -A
git commit -m "chore: fix lint and type issues from performance optimizations"
```
