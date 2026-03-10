# Marketing Route Separation Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Separate the marketing page into its own route group with a minimal layout so it can be statically generated with zero DB queries and zero client-side providers.

**Architecture:** Create a `(marketing)` route group with a bare layout (no ClerkProvider, no React Query, no OneSignal, no Segment). Move all current providers into an `(app)` route group that wraps the existing authenticated/portal routes. The root layout becomes minimal (just `<html>`, `<body>`, fonts, CSS). Middleware rewrites platform-domain `/` to the marketing page.

**Tech Stack:** Next.js 15 App Router, Clerk 7, React Query, Tailwind/DaisyUI

**Solves:** PLA-72 (DB on every request), PLA-73 (full app shell), PLA-75 (dedicated layout), partially PLA-76 (no scripts on marketing)

---

## Current Architecture

```
src/app/
├── layout.tsx              ← ClerkProvider + ALL providers wrap everything
├── page.tsx                ← re-exports (external)/page
├── (external)/
│   ├── page.tsx            ← resolveOrgFromHost() → marketing OR camp landing
│   ├── marketing-page.tsx  ← static component (no DB, no hooks)
│   └── opengraph-image.tsx ← resolveOrgFromHost() → static PNG or dynamic OG
├── (auth)/layout.tsx
├── (public)/layout.tsx
├── (platform)/layout.tsx
├── (platform-public)/layout.tsx
├── (portal)/layout.tsx
└── (embed)/layout.tsx
```

**Problem:** Every page — including the static marketing page — gets wrapped in ClerkProvider, ReactQueryProvider, FeatureFlagProvider, PreferencesStoreProvider, OneSignalInit, SegmentInit, AxiomWebVitals, etc. The marketing page also runs a DB query (`resolveOrgFromHost`) on every request.

## Target Architecture

```
src/app/
├── layout.tsx                   ← MINIMAL: <html>, <body>, fonts, globals.css only
├── (marketing)/
│   ├── layout.tsx               ← empty pass-through (inherits root)
│   ├── page.tsx                 ← static marketing page (no DB, no headers())
│   └── opengraph-image.tsx      ← static: reads /public/marketing/og-playaos.png
├── (app)/
│   ├── layout.tsx               ← ClerkProvider + ALL providers moved here
│   ├── (external)/
│   │   ├── page.tsx             ← camp landing only (always has org context)
│   │   └── opengraph-image.tsx  ← dynamic camp OG image
│   ├── (auth)/layout.tsx
│   ├── (public)/layout.tsx
│   ├── (platform)/layout.tsx
│   ├── (platform-public)/layout.tsx
│   ├── (portal)/layout.tsx
│   └── (embed)/layout.tsx
└── page.tsx                     ← re-exports (marketing)/page
```

**Key insight:** The middleware already knows whether a request is for the marketing domain (`playaos.app`, `www.playaos.app`) vs a camp subdomain. We use middleware rewrites to route marketing requests to `(marketing)` and everything else to `(app)`.

---

## Task 1: Create the marketing route group with minimal layout

**Files:**
- Create: `src/app/(marketing)/layout.tsx`
- Create: `src/app/(marketing)/page.tsx`
- Create: `src/app/(marketing)/opengraph-image.tsx`

**Step 1: Create `(marketing)/layout.tsx`**

This is a pass-through layout. The root layout provides `<html>` and `<body>`, this just passes children through. It exists so Next.js treats `(marketing)` as its own route group.

```tsx
// src/app/(marketing)/layout.tsx
import type { ReactNode } from "react";

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return children;
}
```

**Step 2: Create `(marketing)/page.tsx`**

This is the static marketing page. It imports the existing `MarketingPage` component and exports static metadata. No `headers()`, no DB queries — Next.js can statically generate this.

```tsx
// src/app/(marketing)/page.tsx
import type { Metadata } from "next";

import { MarketingPage } from "../(external)/marketing-page";

const MARKETING_TITLE = "PlayaOS — The operating system for Burning Man theme camps";
const MARKETING_DESCRIPTION =
  "Applications, dues, shifts, logistics, documents — one platform so camp leads can stop wrangling spreadsheets and start building community.";

export const metadata: Metadata = {
  title: MARKETING_TITLE,
  description: MARKETING_DESCRIPTION,
  openGraph: {
    title: MARKETING_TITLE,
    description: MARKETING_DESCRIPTION,
    siteName: "PlayaOS",
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: MARKETING_TITLE,
    description: MARKETING_DESCRIPTION,
  },
};

export default function Page() {
  return <MarketingPage />;
}
```

**Step 3: Create `(marketing)/opengraph-image.tsx`**

Static OG image — just reads the pre-built PNG from disk. No DB query needed.

```tsx
// src/app/(marketing)/opengraph-image.tsx
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const runtime = "nodejs";
export const contentType = "image/png";
export const size = { width: 1200, height: 630 };

export default async function OgImage() {
  const imgBuffer = await readFile(join(process.cwd(), "public/marketing/og-playaos.png"));
  return new Response(imgBuffer, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400, s-maxage=604800",
    },
  });
}
```

**Step 4: Verify the files compile**

Run: `pnpm run build`
Expected: Build succeeds (the routes exist but aren't wired up yet)

**Step 5: Commit**

```
feat: add (marketing) route group with static page and OG image (PLA-75)
```

---

## Task 2: Create the (app) layout and move providers from root

**Files:**
- Create: `src/app/(app)/layout.tsx`
- Modify: `src/app/layout.tsx`

**Step 1: Create `(app)/layout.tsx` with all providers**

Move everything except `<html>`, `<head>`, `<body>`, fonts, and CSS from root layout into here.

```tsx
// src/app/(app)/layout.tsx
import type { ReactNode } from "react";

import { ClerkProvider } from "@clerk/nextjs";
import { AxiomWebVitals } from "next-axiom";
import { Toaster } from "sonner";

import { GlobalErrorHandlers } from "@/components/global-error-handlers";
import { OneSignalInit } from "@/components/onesignal-init";
import { SegmentInit } from "@/components/segment-init";
import { VercelToolbarInject } from "@/components/vercel-toolbar";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import { ReactQueryProvider } from "@/providers/query-provider";
import { PreferencesStoreProvider } from "@/stores/preferences/preferences-provider";

import { FeatureFlagProvider } from "../feature-flag-provider";

export default async function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { theme_mode, content_layout, navbar_style, font } = PREFERENCE_DEFAULTS;
  return (
    <ClerkProvider>
      <FeatureFlagProvider>
        <PreferencesStoreProvider
          themeMode={theme_mode}
          contentLayout={content_layout}
          navbarStyle={navbar_style}
          font={font}
        >
          <ReactQueryProvider>
            {children}
            <AxiomWebVitals />
            <Toaster />
            <GlobalErrorHandlers />
            <OneSignalInit />
            <SegmentInit />
            <VercelToolbarInject />
          </ReactQueryProvider>
        </PreferencesStoreProvider>
      </FeatureFlagProvider>
    </ClerkProvider>
  );
}
```

**Step 2: Simplify root `layout.tsx` to bare minimum**

The root layout should only provide `<html>`, `<body>`, fonts, CSS, `ThemeBootScript`, and metadata. No providers.

```tsx
// src/app/layout.tsx
import type { ReactNode } from "react";

import type { Metadata } from "next";

import { fontVars } from "@/lib/fonts/registry";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import { ThemeBootScript } from "@/scripts/theme-boot";

import "./globals.css";

const PLATFORM_NAME = "PlayaOS";

export const metadata: Metadata = {
  title: {
    default: PLATFORM_NAME,
    template: `%s | ${PLATFORM_NAME}`,
  },
  description: "The operating system for Burning Man theme camps.",
  icons: {
    icon: [{ url: "/logo-nav.png", type: "image/png" }],
    apple: [{ url: "/logo-nav.png", type: "image/png" }],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { content_layout, navbar_style, sidebar_variant, sidebar_collapsible, font } = PREFERENCE_DEFAULTS;
  return (
    <html
      lang="en"
      data-theme="lemonade"
      data-theme-mode="light"
      data-content-layout={content_layout}
      data-navbar-style={navbar_style}
      data-sidebar-variant={sidebar_variant}
      data-sidebar-collapsible={sidebar_collapsible}
      data-font={font}
      suppressHydrationWarning
    >
      <head>
        <ThemeBootScript />
      </head>
      <body className={`${fontVars} min-h-screen antialiased`}>{children}</body>
    </html>
  );
}
```

**Step 3: Commit**

```
refactor: extract providers from root layout into (app) layout (PLA-75)
```

---

## Task 3: Move existing route groups under (app)

**Files:**
- Move: `src/app/(external)/` → `src/app/(app)/(external)/`
- Move: `src/app/(auth)/` → `src/app/(app)/(auth)/`
- Move: `src/app/(public)/` → `src/app/(app)/(public)/`
- Move: `src/app/(platform)/` → `src/app/(app)/(platform)/`
- Move: `src/app/(platform-public)/` → `src/app/(app)/(platform-public)/`
- Move: `src/app/(portal)/` → `src/app/(app)/(portal)/`
- Move: `src/app/(embed)/` → `src/app/(app)/(embed)/`
- Move: `src/app/feature-flag-provider.tsx` → keep in place (referenced by `(app)/layout.tsx` via `../feature-flag-provider`)

**Step 1: Move all route groups**

```bash
mkdir -p src/app/\(app\)
mv src/app/\(external\) src/app/\(app\)/
mv src/app/\(auth\) src/app/\(app\)/
mv src/app/\(public\) src/app/\(app\)/
mv src/app/\(platform\) src/app/\(app\)/
mv src/app/\(platform-public\) src/app/\(app\)/
mv src/app/\(portal\) src/app/\(app\)/
mv src/app/\(embed\) src/app/\(app\)/
```

**Step 2: Fix the root `page.tsx` re-export**

Update `src/app/page.tsx` to point to the new location:

```tsx
// src/app/page.tsx
export { default, generateMetadata } from "./(app)/(external)/page";
```

> **IMPORTANT**: This is temporary. In Task 5 we'll change this to re-export from `(marketing)`. But we need the app to still work during the transition.

**Step 3: Fix `(marketing)/page.tsx` import path**

Update the marketing page import now that `(external)` moved:

```tsx
// src/app/(marketing)/page.tsx — update import
import { MarketingPage } from "../(app)/(external)/marketing-page";
```

**Step 4: Fix any broken `@/` imports**

Since route groups are parenthesized, `@/` path aliases resolve relative to `src/`, not the route group. Moving folders under `(app)` should NOT break `@/` imports. But verify:

Run: `pnpm run build`
Expected: Build succeeds. All routes still work.

**Step 5: Commit**

```
refactor: move route groups under (app) to inherit provider layout (PLA-75)
```

---

## Task 4: Simplify (external)/page.tsx — remove marketing branch

**Files:**
- Modify: `src/app/(app)/(external)/page.tsx`
- Modify: `src/app/(app)/(external)/opengraph-image.tsx`

**Step 1: Remove the marketing fallback from (external)/page.tsx**

Since marketing requests will be routed to `(marketing)`, the `(external)/page.tsx` will ONLY serve camp landing pages. Remove the `if (!org)` marketing branch.

```tsx
// src/app/(app)/(external)/page.tsx
import { cache } from "react";

import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";

import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import type { Metadata } from "next";

import { getCampFeatures } from "@/config/camp";
import { getLandingDefaults, getLandingStory } from "@/lib/cms/landing";
import { getHeroProps, getLogoProps } from "@/lib/cms/site-settings";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { type ResolvedOrg, resolveOrgFromHost } from "@/lib/org-context";

import { LandingSections } from "./blocks";

function getLandingDescription(): string {
  return getCampFeatures().offersMeals
    ? "Join our participatory theme camp at Burning Man — community, meals, and shared resources."
    : "Join our participatory theme camp at Burning Man — community and shared resources.";
}

const getOrg = cache(async (): Promise<ResolvedOrg> => {
  const hdrs = await headers();
  const host = hdrs.get("x-org-host") ?? hdrs.get("host") ?? "";
  return await resolveOrgFromHost(host);
});

export async function generateMetadata(): Promise<Metadata> {
  const org = await getOrg();
  const title = `${org.name} | Theme Camp`;
  const description = getLandingDescription();

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      siteName: org.name,
      locale: "en_US",
      type: "website",
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/opengraph-image"],
    },
  };
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const org = await getOrg();
  const params = await searchParams;
  const isDraft = params.draft === "true";
  const version = isDraft ? ("draft" as const) : ("published" as const);

  const [{ userId: clerkUserId }, landingStory, logo, hero] = await Promise.all([
    auth(),
    getLandingStory(version),
    getLogoProps(),
    getHeroProps(),
  ]);

  const sections = landingStory?.content.sections;

  let dashboardHref: string | null = null;
  if (clerkUserId) {
    const profile = await db.query.profiles.findFirst({
      where: eq(profiles.clerkUserId, clerkUserId),
      columns: { role: true, status: true },
    });
    if (!profile) {
      dashboardHref = "/apply";
    } else if (profile.status === "pending") {
      dashboardHref = "/apply/status";
    } else if (profile.role === "admin") {
      dashboardHref = "/admin/dashboard";
    } else {
      dashboardHref = "/member/dashboard";
    }
  }

  return (
    <div data-theme="lemonade" className="flex min-h-screen flex-col items-center bg-base-100 px-4 py-8">
      <div className="mb-8">
        <Image src={logo.src} alt={logo.alt} width={200} height={200} className="rounded-2xl" />
      </div>
      <div className="w-full max-w-md sm:max-w-lg">
        <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
          <div className="space-y-6 bg-white px-4 py-6 sm:px-6 sm:py-8">
            {sections && sections.length > 0 ? (
              <LandingSections sections={sections} dashboardHref={dashboardHref} />
            ) : (
              <LandingPageFallback dashboardHref={dashboardHref} heroSrc={hero.src} heroAlt={hero.alt} />
            )}
          </div>
        </div>
        <footer className="mt-8 flex justify-center gap-4 text-base-content/60 text-sm">
          <Link href="/terms" className="hover:text-base-content hover:underline">
            Terms of Service
          </Link>
          <span>·</span>
          <Link href="/privacy" className="hover:text-base-content hover:underline">
            Privacy Policy
          </Link>
        </footer>
      </div>
    </div>
  );
}

function LandingPageFallback({
  dashboardHref,
  heroSrc,
  heroAlt,
}: {
  dashboardHref: string | null;
  heroSrc: string;
  heroAlt: string;
}) {
  const d = getLandingDefaults().hero;
  return (
    <>
      <div className="text-center">
        <h1 className="mb-2 font-bold text-3xl">{d.title}</h1>
        <p className="text-base-content/80">{d.subtitle}</p>
      </div>
      <div className="overflow-hidden rounded-lg">
        <div className="relative h-48 w-full">
          <Image src={heroSrc} alt={heroAlt} fill className="object-cover" priority />
        </div>
      </div>
      <div className="space-y-3 text-center">
        <p className="text-base-content/80 text-sm">{d.description}</p>
        <ul className="space-y-1 text-base-content/60 text-sm">
          {d.perks.map((perk) => (
            <li key={perk}>{perk}</li>
          ))}
        </ul>
      </div>
      <div className="space-y-3">
        <Link href="/apply" className="btn btn-primary btn-block">
          {d.apply_button_text}
        </Link>
        {dashboardHref ? (
          <Link href={dashboardHref} className="btn btn-outline btn-block">
            Go to Dashboard
          </Link>
        ) : (
          <Link href="/login" className="btn btn-outline btn-block">
            {d.login_button_text}
          </Link>
        )}
      </div>
      {!dashboardHref && (
        <p className="text-center text-base-content/60 text-sm">
          {d.status_text}{" "}
          <Link href="/apply/status" className="link link-primary">
            {d.status_link_text}
          </Link>
        </p>
      )}
    </>
  );
}
```

**Step 2: Simplify (external)/opengraph-image.tsx — camp-only**

Remove the marketing branch. This OG handler only serves camp subdomains now.

```tsx
// src/app/(app)/(external)/opengraph-image.tsx
import { headers } from "next/headers";
import { ImageResponse } from "next/og";

import { resolveOrgFromHost } from "@/lib/org-context";

export const runtime = "nodejs";
export const contentType = "image/png";
export const size = { width: 1200, height: 630 };
export const dynamic = "force-dynamic";

export default async function OgImage() {
  const hdrs = await headers();
  const host = hdrs.get("x-org-host") ?? hdrs.get("host") ?? "";
  const org = await resolveOrgFromHost(host);

  const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";
  const subtitle = org.customDomain ?? `${org.slug}.${BASE_DOMAIN}`;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "flex-start",
        padding: "60px 80px",
        background: "linear-gradient(135deg, #1e1b4b 0%, #7c3aed 40%, #f97316 80%, #fbbf24 100%)",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ fontSize: 72, fontWeight: 800, color: "white", lineHeight: 1.1, maxWidth: "900px", marginBottom: "16px" }}>
        {org.name}
      </div>
      <div style={{ fontSize: 28, color: "rgba(255, 255, 255, 0.85)", marginBottom: "auto" }}>
        {subtitle}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", width: "100%" }}>
        <div style={{ fontSize: 20, color: "rgba(255, 255, 255, 0.5)" }}>Powered by PlayaOS</div>
      </div>
    </div>,
    { ...size },
  );
}
```

**Step 3: Commit**

```
refactor: remove marketing fallback from (external) — now camp-only (PLA-75)
```

---

## Task 5: Wire up middleware routing

**Files:**
- Modify: `src/proxy.ts`
- Modify: `src/app/page.tsx`

**Step 1: Update middleware to rewrite marketing domain `/` to `(marketing)` page**

The key insight: Next.js route groups are invisible in URLs. `(marketing)/page.tsx` and `(app)/(external)/page.tsx` both resolve to `/`. We need the middleware to rewrite marketing-domain requests to a distinct URL path that maps to the marketing route.

**Actually — route groups with parentheses are NOT reflected in the URL.** Both `(marketing)/page.tsx` and `(app)/(external)/page.tsx` would conflict as they both try to handle `/`. We need a different approach.

**Revised approach:** Use a physical path `/marketing` as an internal rewrite target:

1. Rename `(marketing)` to a real route: `src/app/marketing/page.tsx` (or keep `(marketing)` and add a rewrite)
2. Middleware rewrites `playaos.app/` → `/marketing` internally

But wait — if we use `(marketing)/page.tsx`, it conflicts with `(app)/(external)/page.tsx` at `/`. The solution: **delete the root `page.tsx` re-export** and let the middleware handle routing:

- Marketing domain (`playaos.app`) → middleware rewrites `/` to `/m` (internal path)
- Camp subdomain → middleware lets `/` through normally → hits `(app)/(external)/page.tsx`

**Step 1a: Rename (marketing) to use a physical internal path**

Move `src/app/(marketing)/page.tsx` → `src/app/(marketing)/m/page.tsx` (the `/m` path is internal-only, rewritten by middleware).

Or simpler: just use `src/app/m/page.tsx` (no route group needed since the root layout is already minimal).

```bash
# Restructure marketing to use /m internal path
mv src/app/\(marketing\)/page.tsx src/app/\(marketing\)/m_temp
rmdir src/app/\(marketing\) 2>/dev/null || true
mkdir -p src/app/m
mv src/app/\(marketing\)/m_temp src/app/m/page.tsx
mv src/app/\(marketing\)/opengraph-image.tsx src/app/m/
mv src/app/\(marketing\)/layout.tsx src/app/m/
```

Actually, let's keep it cleaner: **use a `(marketing)` route group but put the page at a real segment `/m`**:

```
src/app/(marketing)/m/page.tsx           ← serves /m
src/app/(marketing)/m/opengraph-image.tsx ← serves /m/opengraph-image
```

No — even simpler. We don't need a route group at all since root layout is already minimal:

```
src/app/m/page.tsx               ← serves /m (static marketing page)
src/app/m/opengraph-image.tsx    ← serves /m/opengraph-image (static OG)
```

**Step 1b: Update middleware to rewrite marketing domain `/` → `/m`**

```typescript
// In src/proxy.ts, inside the marketing domain block:

// --- Marketing site (www. or base domain) ---
if (hostname === BASE_DOMAIN || hostname === `www.${BASE_DOMAIN}`) {
  if (isPortalRoute(request)) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  // Rewrite root to internal marketing page (not a redirect — URL stays as /)
  if (request.nextUrl.pathname === "/") {
    return NextResponse.rewrite(new URL("/m", request.url));
  }
  return NextResponse.next();
}
```

**Step 2: Delete the root `page.tsx` re-export**

Since the middleware handles routing, we no longer need the root page.tsx. Camp subdomains will hit `(app)/(external)/page.tsx` directly at `/`.

Wait — but `(app)/(external)/page.tsx` resolves to `/` and `m/page.tsx` resolves to `/m`. There's no conflict. But we still need to DELETE `src/app/page.tsx` because it also resolves to `/` and would conflict with `(app)/(external)/page.tsx`.

Actually — `(app)` is a route group (parenthesized), so `(app)/(external)/page.tsx` resolves to `/` at the URL level. And `src/app/page.tsx` ALSO resolves to `/`. That's a conflict.

**Solution:** Delete `src/app/page.tsx`. The `(app)/(external)/page.tsx` handles camp subdomain `/`. The middleware rewrites marketing domain `/` to `/m`.

```bash
rm src/app/page.tsx
```

**Step 3: Add `/m` to public routes in middleware**

```typescript
const isPublicRoute = createRouteMatcher([
  "/",
  "/m",           // ← internal marketing page path
  "/apply(.*)",
  // ... rest unchanged
]);
```

**Step 4: Verify build and test**

Run: `pnpm run build`
Expected: Build succeeds. No conflicting pages at `/`.

**Step 5: Commit**

```
feat: wire up middleware rewrite for marketing page separation (PLA-75)
```

---

## Task 6: Verify everything works end-to-end

**Step 1: Run the full test suite**

```bash
pnpm test -- --run --pool=forks
```

Expected: All tests pass.

**Step 2: Run the build**

```bash
pnpm run build
```

Expected: Build succeeds. Check the build output for:
- `/m` should appear as a static page (●) not dynamic (ƒ)
- `/` should appear as dynamic (ƒ) — it's the camp landing page

**Step 3: Run linting**

```bash
npx biome check src/
```

Expected: 0 errors.

**Step 4: Manual smoke test (dev server)**

```bash
pnpm dev
```

Test:
- `http://localhost:3000/` → should show camp landing or redirect (localhost is platform domain)
- `http://localhost:3000/m` → should show marketing page (direct access)

**Step 5: Commit any fixes**

---

## Task 7: Update test files for new paths

**Files:**
- Modify: Any test files that import from moved paths

**Step 1: Search for broken imports**

```bash
# Find any imports referencing old paths
grep -r "from.*app/(external)" src/ --include="*.test.*" --include="*.spec.*"
grep -r "from.*app/(auth)" src/ --include="*.test.*" --include="*.spec.*"
grep -r "from.*app/(portal)" src/ --include="*.test.*" --include="*.spec.*"
```

Since these are route groups and tests use `@/` imports (which resolve via `src/`), the moves should not break test imports. But `@/` aliases that reference files INSIDE route groups by relative path might break.

**Step 2: Fix any broken imports**

Update any relative imports that reference the old paths.

**Step 3: Run tests again**

```bash
pnpm test -- --run --pool=forks
```

**Step 4: Commit**

```
fix: update test imports for route group restructure (PLA-75)
```

---

## Risk Assessment

| Risk | Mitigation |
|------|-----------|
| Route conflict at `/` | Delete `src/app/page.tsx`, let middleware + route groups handle it |
| Broken `@/` imports after move | `@/` resolves to `src/`, route groups are transparent in paths — should be fine |
| Clerk context missing in `(app)` routes | ClerkProvider is in `(app)/layout.tsx` — all auth routes are under `(app)` |
| OG image not found on marketing domain | Middleware rewrites `/` to `/m`, OG image lives at `/m/opengraph-image` — but social crawlers request `/opengraph-image` at root. Need to verify Next.js resolves the OG from the rewritten path. If not, may need a static `public/opengraph-image.png` fallback. |
| Camp landing breaks | Camp subdomains don't hit the rewrite — they go straight to `(app)/(external)/page.tsx` at `/` |
| Existing deep links to marketing page | The URL doesn't change (`/` stays `/`). The rewrite is internal only. |

## OG Image Concern

Social media crawlers request the OG image URL from the `<meta>` tag. The marketing page's metadata sets OG images. Since `(marketing)/m/page.tsx` exports `metadata` with no explicit OG image URL, Next.js will look for `opengraph-image.tsx` in the same route segment (`/m/opengraph-image`). But the `<meta>` tag will have `content="/m/opengraph-image"` which is an internal path.

**Fix:** The marketing page should explicitly set the OG image URL to the static file:

```tsx
// In (marketing) metadata
openGraph: {
  // ...
  images: [{ url: "/marketing/og-playaos.png", width: 1200, height: 630 }],
},
```

This serves the pre-built PNG directly from `public/` — no generation needed.
