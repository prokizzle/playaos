# Lighthouse Performance Optimization Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Improve Core Web Vitals (LCP 4.7s → <2.5s, TBT 1,050ms → <200ms) by deferring fonts, adding preconnect hints, enabling Sentry source maps, and committing housekeeping files.

**Architecture:** Lazy-load 9 of 12 Google Fonts so only Inter + Geist Mono load on first paint (Outfit deferred to marketing route). Add `<link rel="preconnect">` for critical origins. Enable `productionBrowserSourceMaps` in Sentry config. Commit existing `robots.txt`.

**Tech Stack:** Next.js 15, next/font/google, DaisyUI/Tailwind, Sentry, Vercel

---

### Task 1: Commit `public/robots.txt`

This file is already created and untracked. Just commit it.

**Files:**
- Stage: `public/robots.txt`

**Step 1: Verify the file exists and has correct content**

Run: `cat public/robots.txt`
Expected: `User-agent: * / Allow: /`

**Step 2: Commit**

```bash
git add public/robots.txt
git commit -m "chore: add robots.txt"
```

---

### Task 2: Defer non-critical fonts (biggest LCP/TBT win)

All 12 Google Fonts load eagerly on every page via `fontVars` in `layout.tsx`. Only **Inter** (default sans) and **Geist Mono** (default mono) are needed on first paint. The other 10 are user-selectable theme fonts or route-specific (Outfit for marketing).

**Files:**
- Modify: `src/lib/fonts/registry.ts`
- Modify: `src/app/layout.tsx`

**Step 1: Split font registry into critical vs deferred**

In `src/lib/fonts/registry.ts`, separate critical fonts (Inter, Geist Mono) from deferred fonts. Critical fonts keep their current eager loading. Deferred fonts get `preload: false` added to their `next/font/google` options — this tells Next.js not to inject `<link rel="preload">` tags in `<head>`, so the browser only fetches them when CSS actually references their `font-family`.

```typescript
// Critical fonts — loaded on every page, preloaded in <head>
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-geist-mono",
});

// Deferred fonts — available but NOT preloaded (loaded on-demand when selected)
const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-jakarta",
  preload: false,
});

const roboto = Roboto({
  subsets: ["latin"],
  display: "swap",
  weight: ["400", "500", "700"],
  variable: "--font-roboto",
  preload: false,
});

// ... same pattern for geist, poppins, outfit, dmSans, nunito, gabriela, manrope, greatVibes
```

Add `preload: false` to these 10 font declarations: `jakarta`, `roboto`, `geist`, `poppins`, `outfit`, `dmSans`, `nunito`, `gabriela`, `manrope`, `greatVibes`.

**Step 2: Split `fontVars` into critical vs all**

Export two variables instead of one:

```typescript
// Critical font CSS variables — always in <body> class for immediate availability
export const criticalFontVars = [inter, geistMono].map((f) => f.variable).join(" ");

// All font CSS variables — still needed for theme font switching
export const fontVars = (Object.values(fontRegistry) as Array<(typeof fontRegistry)[FontKey]>)
  .map((f) => f.font.variable)
  .join(" ");
```

**Step 3: Update `layout.tsx` to use `criticalFontVars` + deferred vars**

In `src/app/layout.tsx`, keep ALL font variables on the body (they're needed for CSS `var()` references when the user switches fonts), but now the browser will only preload 2 fonts instead of 12:

```typescript
import { fontVars } from "@/lib/fonts/registry";
// No change to the body className — fontVars still contains all variables.
// The optimization is that `preload: false` on 10 fonts prevents <link rel="preload"> injection.
```

Actually — since `fontVars` still joins all variables, layout.tsx needs **no code change**. The win is entirely from `preload: false` in registry.ts.

**Step 4: Build and verify**

Run: `pnpm run build`
Expected: Build succeeds. Check the HTML output — only Inter and Geist Mono should have `<link rel="preload">` tags.

**Step 5: Commit**

```bash
git add src/lib/fonts/registry.ts
git commit -m "perf(fonts): defer preload for 10 non-critical fonts

Only Inter (default sans) and Geist Mono (default mono) preload on first
paint. Other fonts load on-demand when selected via theme preferences.
Reduces initial font payload from ~12 fonts to 2."
```

---

### Task 3: Add preconnect hints for critical third-party origins

Preconnect hints let the browser start DNS + TCP + TLS handshakes early, before discovering the resource in HTML/CSS.

**Files:**
- Modify: `src/app/layout.tsx`

**Step 1: Add preconnect links in `<head>`**

In `src/app/layout.tsx`, add these inside the existing `<head>` block, before `<ThemeBootScript />`:

```tsx
<head>
  {/* Preconnect to critical third-party origins */}
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
  <ThemeBootScript />
</head>
```

Only Google Fonts origins are critical path. Sentry/Axiom/OneSignal/Segment are deferred scripts and don't benefit from preconnect.

**Step 2: Build and verify**

Run: `pnpm run build`
Expected: Build succeeds. Preconnect tags should appear in HTML `<head>`.

**Step 3: Commit**

```bash
git add src/app/layout.tsx
git commit -m "perf: add preconnect hints for Google Fonts origins"
```

---

### Task 4: Enable Sentry production source maps

Sentry uploads source maps during build, but the browser can't use them for stack trace debugging unless `productionBrowserSourceMaps` is enabled.

**Files:**
- Modify: `next.config.mjs`

**Step 1: Add `productionBrowserSourceMaps` to nextConfig**

```javascript
const nextConfig = {
  reactCompiler: true,
  experimental: {
    authInterrupts: true,
  },
  compiler: {
    removeConsole: process.env.NODE_ENV === "production",
  },
  productionBrowserSourceMaps: true,
  images: {
    remotePatterns: [{ hostname: "www.gravatar.com" }, { hostname: "*.public.blob.vercel-storage.com" }],
  },
};
```

**Step 2: Build and verify**

Run: `pnpm run build`
Expected: Build succeeds. Source maps generated for browser bundles.

**Step 3: Commit**

```bash
git add next.config.mjs
git commit -m "perf(sentry): enable productionBrowserSourceMaps for better stack traces"
```

---

### Task 5: Admin dashboard — extract server component sections with Suspense

The admin and member dashboard pages currently fetch all data sequentially. Extract independent data-fetching sections into separate async Server Components wrapped in `<Suspense>` to enable parallel streaming SSR.

**Files:**
- Modify: `src/app/(portal)/admin/dashboard/page.tsx`
- Modify: `src/app/(portal)/member/dashboard/page.tsx`
- Check existing: `src/app/(portal)/admin/dashboard/sections/` (already created)
- Check existing: `src/app/(portal)/member/dashboard/sections/` (already created)

**Step 1: Review current dashboard pages**

Read both dashboard pages to understand current data fetching patterns and what sections exist.

**Step 2: Wrap each independent section in Suspense with skeleton fallback**

Each section that makes its own data fetch should be an async Server Component:

```tsx
// In the dashboard page:
<Suspense fallback={<div className="skeleton h-48 w-full" />}>
  <RecentAppsSection />
</Suspense>
<Suspense fallback={<div className="skeleton h-48 w-full" />}>
  <StatsSection />
</Suspense>
```

**Step 3: Build and verify**

Run: `pnpm run build`
Expected: Build succeeds. Dashboard sections should stream independently.

**Step 4: Commit**

```bash
git add src/app/(portal)/admin/dashboard/ src/app/(portal)/member/dashboard/
git commit -m "perf(dashboard): wrap sections in Suspense for parallel streaming SSR"
```

---

### Task 6: Run `@next/bundle-analyzer` to identify unused JS (research only)

This is an investigation task — install the analyzer, run a build, and document the largest bundles.

**Step 1: Install analyzer**

```bash
pnpm add -D @next/bundle-analyzer
```

**Step 2: Create analyzer config wrapper**

Temporarily wrap nextConfig in `next.config.mjs`:

```javascript
import withBundleAnalyzer from "@next/bundle-analyzer";
const analyze = withBundleAnalyzer({ enabled: process.env.ANALYZE === "true" });
// Wrap: export default withSentryConfig(analyze(withAxiom(withVercelToolbar(nextConfig))), { ... })
```

**Step 3: Run analysis build**

```bash
ANALYZE=true pnpm run build
```

Expected: Opens browser tabs with bundle treemaps.

**Step 4: Document findings**

Save a summary of the largest bundles and any obviously unused dependencies to `docs/plans/2026-03-08-bundle-analysis.md`.

**Step 5: Remove analyzer wrapper (keep devDependency for future use)**

Revert the temporary wrapper in `next.config.mjs`.

**Step 6: Commit**

```bash
git add next.config.mjs package.json pnpm-lock.yaml docs/plans/2026-03-08-bundle-analysis.md
git commit -m "chore: add bundle analyzer and document findings"
```

---

## Skipped Items

- **Redirect chains**: Research confirmed clean redirect logic in `src/proxy.ts` (max 1 hop). No action needed.
- **Color contrast audit**: DaisyUI themes handle contrast. Low-priority; can be a separate accessibility pass.

---

## Execution Order

Tasks 1–4 are independent and can be parallelized.
Task 5 depends on reading the current dashboard code.
Task 6 is research/investigation and can run independently.

Recommended: Parallel-execute Tasks 1-4, then Task 5, then Task 6.
