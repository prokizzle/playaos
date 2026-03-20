# Vercel Microfrontends.json Migration Implementation Plan

> **For agentic workers:** REQUIRED: Use linear-superpowers:linear-cowork to create Linear issues from this plan. Code execution happens from individual Linear issues, not directly from this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace manual `beforeFiles` rewrites with Vercel's native `microfrontends.json` + group routing, and clean up the `external?: boolean` workaround from `AdminShellLayout`.

**Architecture:** `apps/portal` becomes the default microfrontend (holds `microfrontends.json`, catches all unmatched routes). `apps/portal-admin-members` is a zone claiming `/admin/members/**`. Both `next.config.ts` files are wrapped with `withMicrofrontends()` from `@vercel/microfrontends/next/config`. Vercel routes requests at the network layer — no env vars, no rewrites needed. `PrefetchCrossZoneLinks` from `@vercel/microfrontends` wraps zone app layouts to prefetch cross-zone assets on hover.

**Tech Stack:** Next.js 15, `@vercel/microfrontends`, Vercel microfrontend groups, pnpm workspaces, Turborepo

---

## File Structure

| File | Change |
|------|--------|
| `apps/portal/microfrontends.json` | **Create** — routing config; portal is default, portal-admin-members claims `/admin/members` |
| `apps/portal/next.config.ts` | **Modify** — remove `beforeFiles` rewrites + env var; add `withMicrofrontends()` wrapper |
| `apps/portal/package.json` | **Modify** — add `@vercel/microfrontends` dependency |
| `apps/portal-admin-members/next.config.ts` | **Modify** — add `withMicrofrontends()` wrapper |
| `apps/portal-admin-members/package.json` | **Modify** — add `@vercel/microfrontends` dependency |
| `apps/portal-admin-members/src/app/layout.tsx` | **Modify** — remove `external: true` flags; wrap with `PrefetchCrossZoneLinks` |
| `packages/ui/src/AdminShellLayout.tsx` | **Modify** — remove `external?: boolean` from `NavItem`; replace `<Link>` with `<a>` for nav items; import `Link` from `next/link` no longer needed in nav |
| `packages/ui/src/AdminShellLayout.test.tsx` | **Modify** — update tests to reflect `<a>` nav rendering |

---

## Chunk 1: Remove beforeFiles rewrites and add microfrontends.json

### Task 1: Install `@vercel/microfrontends` in portal and zone app

**Files:**
- Modify: `apps/portal/package.json`
- Modify: `apps/portal-admin-members/package.json`

- [ ] **Step 1: Add the dependency to both apps**

```bash
cd apps/portal && pnpm add @vercel/microfrontends
cd ../portal-admin-members && pnpm add @vercel/microfrontends
```

- [ ] **Step 2: Verify lockfile updated**

```bash
# From repo root
git diff pnpm-lock.yaml | grep "@vercel/microfrontends" | head -5
```

Expected: new entries for `@vercel/microfrontends` in the lockfile.

- [ ] **Step 3: Commit**

```bash
git add apps/portal/package.json apps/portal-admin-members/package.json pnpm-lock.yaml
git commit -m "chore: add @vercel/microfrontends to portal and zone apps"
```

---

### Task 2: Create `microfrontends.json` in the portal (default app)

**Files:**
- Create: `apps/portal/microfrontends.json`

The package names (`@playa-os/portal`, `@playa-os/portal-admin-members`) must match the `name` field in each app's `package.json`. The default app has no `routing` property — it catches all unmatched requests. The zone app claims its paths via `routing.paths`.

The `development.fallback` on the default app tells the local dev proxy where to send requests when a zone app isn't running locally. Point it at the Vercel preview URL for the portal so local dev on a single zone still works.

- [ ] **Step 1: Create the config file**

```json
// apps/portal/microfrontends.json
{
  "$schema": "https://openapi.vercel.sh/microfrontends.json",
  "applications": {
    "@playa-os/portal": {
      "development": {
        "fallback": "https://playa-os-portal.vercel.app",
        "local": 3000
      }
    },
    "@playa-os/portal-admin-members": {
      "routing": [
        {
          "paths": ["/admin/members", "/admin/members/:path*"]
        }
      ],
      "development": {
        "local": 3001
      }
    }
  }
}
```

- [ ] **Step 2: Verify the file is valid JSON**

```bash
node -e "JSON.parse(require('fs').readFileSync('apps/portal/microfrontends.json','utf8')); console.log('valid')"
```

Expected: `valid`

- [ ] **Step 3: Commit**

```bash
git add apps/portal/microfrontends.json
git commit -m "feat: add microfrontends.json to portal container"
```

---

### Task 3: Wrap portal `next.config.ts` with `withMicrofrontends()`

**Files:**
- Modify: `apps/portal/next.config.ts`

Remove the `beforeFiles` rewrites and `ZONE_ADMIN_MEMBERS_URL` env var entirely. Wrap the config export with `withMicrofrontends()` — this auto-generates a unique asset prefix to prevent static asset collisions between zones.

- [ ] **Step 1: Update `apps/portal/next.config.ts`**

```typescript
import type { NextConfig } from "next";
import { withMicrofrontends } from "@vercel/microfrontends/next/config";

const nextConfig: NextConfig = {
  // Portal app fetches all data through @playa-os/api-client — no direct DB access
  output: "standalone",
  transpilePackages: ["@playa-os/ui", "@playa-os/auth", "@playa-os/api-client", "@playa-os/shared"],
};

export default withMicrofrontends(nextConfig);
```

- [ ] **Step 2: Typecheck**

```bash
cd apps/portal && npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add apps/portal/next.config.ts
git commit -m "feat: wrap portal next.config with withMicrofrontends()"
```

---

### Task 4: Wrap zone `next.config.ts` with `withMicrofrontends()`

**Files:**
- Modify: `apps/portal-admin-members/next.config.ts`

The zone keeps `basePath: "/admin/members"` — this is still needed so the zone app's internal routes and assets are scoped correctly. `withMicrofrontends()` adds the asset prefix on top.

- [ ] **Step 1: Update `apps/portal-admin-members/next.config.ts`**

```typescript
import type { NextConfig } from "next";
import { withMicrofrontends } from "@vercel/microfrontends/next/config";

const nextConfig: NextConfig = {
  basePath: "/admin/members",
  output: "standalone",
  transpilePackages: ["@playa-os/ui", "@playa-os/auth", "@playa-os/api-client", "@playa-os/shared"],
};

export default withMicrofrontends(nextConfig);
```

- [ ] **Step 2: Typecheck**

```bash
cd apps/portal-admin-members && npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add apps/portal-admin-members/next.config.ts
git commit -m "feat: wrap portal-admin-members next.config with withMicrofrontends()"
```

---

## Chunk 2: Clean up AdminShellLayout and zone layout

### Task 5: Remove `external?: boolean` from `NavItem`; use `<a>` for nav

**Files:**
- Modify: `packages/ui/src/AdminShellLayout.tsx`
- Modify: `packages/ui/src/AdminShellLayout.test.tsx`

Cross-zone nav is always a hard page navigation — `<a>` is always correct for nav links. Removing the `external` flag simplifies the `NavItem` API. The `next/link` import is still needed for the "Member View" button at the bottom of the sidebar, so keep it.

- [ ] **Step 1: Update the tests first** (TDD — verify they fail with current code, then fix)

Open `packages/ui/src/AdminShellLayout.test.tsx`. Find the test that checks nav link rendering. Update it to assert `<a>` tags are used (not `<Link>`/Next router links):

```typescript
// In AdminShellLayout.test.tsx — update the nav rendering test:
it("renders nav items as <a> tags", () => {
  const navItems = [
    { href: "/admin", label: "Dashboard" },
    { href: "/admin/members", label: "Members" },
  ];
  render(
    <AdminShellLayout navItems={navItems} orgName="Test Org" profileName="Test User">
      <div>content</div>
    </AdminShellLayout>
  );
  const links = screen.getAllByRole("link", { name: /Dashboard|Members/ });
  links.forEach((link) => {
    expect(link.tagName).toBe("A");
    // Ensure it's a plain anchor, not a Next.js Link (which adds extra props)
    expect(link).not.toHaveAttribute("data-discover");
  });
});
```

- [ ] **Step 2: Run tests — confirm failure**

```bash
cd packages/ui && pnpm test -- AdminShellLayout
```

Expected: test for nav rendering fails (currently renders `<Link>` which adds `data-discover`).

- [ ] **Step 3: Update `AdminShellLayout.tsx`**

```typescript
import type { ReactNode } from "react";

import Link from "next/link";

import { Menu, User } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
}

export interface AdminShellLayoutProps {
  navItems: NavItem[];
  orgName: string;
  profileName: string;
  children: ReactNode;
}

/**
 * Shared admin shell layout — DaisyUI drawer with responsive sidebar.
 * Used by the portal container and all zone apps to ensure consistent
 * navigation chrome without duplicating markup.
 *
 * Nav items use plain <a> tags so cross-zone navigation works correctly
 * regardless of which zone app is rendering the shell. PrefetchCrossZoneLinks
 * (from @vercel/microfrontends) should wrap this component in zone apps to
 * enable hover-prefetching of cross-zone assets.
 */
export function AdminShellLayout({ navItems, orgName, profileName, children }: AdminShellLayoutProps) {
  return (
    <div className="drawer lg:drawer-open">
      <input id="admin-drawer" type="checkbox" className="drawer-toggle" />

      {/* Main content area */}
      <div className="drawer-content flex flex-col">
        {/* Mobile navbar with hamburger */}
        <div className="navbar sticky top-0 z-40 w-full bg-base-200 lg:hidden">
          <div className="flex-none">
            <label htmlFor="admin-drawer" aria-label="open sidebar" className="btn btn-square btn-ghost">
              <Menu className="h-6 w-6" />
            </label>
          </div>
          <div className="flex-1 px-2">
            <span className="font-bold">{orgName}</span>
          </div>
        </div>

        {/* Page content */}
        <main className="flex-1 p-4 md:p-8">{children}</main>
      </div>

      {/* Sidebar drawer */}
      <div className="drawer-side z-50">
        <label htmlFor="admin-drawer" aria-label="close sidebar" className="drawer-overlay" />
        <aside className="min-h-full w-64 bg-base-200 p-4">
          {/* Header */}
          <div className="mb-8">
            <h1 className="font-bold text-xl">{orgName}</h1>
            <p className="text-base-content/60 text-sm">{profileName}</p>
          </div>

          {/* Navigation — plain <a> tags work for both same-zone and cross-zone links */}
          <nav>
            <ul className="menu w-full">
              {navItems.map((item) => (
                <li key={item.href}>
                  <a href={item.href}>{item.label}</a>
                </li>
              ))}
            </ul>
          </nav>

          {/* Member View Link */}
          <div className="mt-8 border-t pt-4">
            <Link href="/member" className="btn btn-outline w-full">
              <User className="mr-2 h-4 w-4" />
              Member View
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run tests — confirm pass**

```bash
cd packages/ui && pnpm test -- AdminShellLayout
```

Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add packages/ui/src/AdminShellLayout.tsx packages/ui/src/AdminShellLayout.test.tsx
git commit -m "refactor: replace Link with <a> in AdminShellLayout nav, remove external flag"
```

---

### Task 6: Update zone app layout — remove `external` flags, add `PrefetchCrossZoneLinks`

**Files:**
- Modify: `apps/portal-admin-members/src/app/layout.tsx`

Remove all `external: true` flags from `NAV_ITEMS` (the `NavItem` type no longer has that field). The "Members" item stays at `href: "/"` (the zone root). Wrap the `AdminShellLayout` with `PrefetchCrossZoneLinks` so hovering a cross-zone link prefetches its JS chunks, reducing perceived navigation latency.

`PrefetchCrossZoneLinks` works by scanning `<a>` tags within its subtree and adding prefetch `<link>` elements. It must be a Client Component — but the zone layout is a Server Component. The fix: `PrefetchCrossZoneLinks` is already a Client Component inside `@vercel/microfrontends`, so you can import and use it directly in a Server Component layout without adding `"use client"` yourself.

- [ ] **Step 1: Update `apps/portal-admin-members/src/app/layout.tsx`**

```typescript
import type { ReactNode } from "react";

import { PrefetchCrossZoneLinks } from "@vercel/microfrontends";
import { AdminShellLayout, type NavItem } from "@playa-os/ui";
import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Members — PlayaOS",
  description: "Camp member management",
};

const NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "Dashboard" },
  { href: "/", label: "Members" },
  { href: "/admin/applications", label: "Applications" },
  { href: "/admin/shelters", label: "Shelters" },
  { href: "/admin/shifts", label: "Shifts" },
  { href: "/admin/payments", label: "Payments" },
  { href: "/admin/kitchen", label: "Kitchen" },
  { href: "/admin/documents", label: "Documents" },
  { href: "/admin/email", label: "Email" },
  { href: "/admin/calendar", label: "Calendar" },
  { href: "/admin/settings", label: "Settings" },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  // TODO: Fetch org name and profile from API using org context
  return (
    <html lang="en" data-theme="light">
      <body className="min-h-screen bg-base-200">
        <PrefetchCrossZoneLinks>
          <AdminShellLayout navItems={NAV_ITEMS} orgName="Camp Admin" profileName="Admin User">
            {children}
          </AdminShellLayout>
        </PrefetchCrossZoneLinks>
      </body>
    </html>
  );
}
```

- [ ] **Step 2: Typecheck**

```bash
cd apps/portal-admin-members && npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 3: Build portal-admin-members to confirm no runtime errors**

```bash
# From repo root
pnpm turbo run build --filter=@playa-os/portal-admin-members
```

Expected: `Tasks: 1 successful` (or similar), no build errors.

- [ ] **Step 4: Commit**

```bash
git add apps/portal-admin-members/src/app/layout.tsx
git commit -m "feat: add PrefetchCrossZoneLinks and remove external nav flags in zone layout"
```

---

### Task 7: Verify full build

- [ ] **Step 1: Build both portal and zone**

```bash
# From repo root
pnpm turbo run build --filter=@playa-os/portal --filter=@playa-os/portal-admin-members
```

Expected: both succeed, no type or build errors.

- [ ] **Step 2: Run all unit tests**

```bash
pnpm test
```

Expected: all tests pass.

- [ ] **Step 3: Run biome lint**

```bash
npx biome check apps/portal apps/portal-admin-members packages/ui
```

Expected: no errors.

---

## Chunk 3: Linear housekeeping

### Task 8: Update Linear issues to reflect the pivot

- [ ] **Close PLA-120** — superseded by `microfrontends.json` approach; add comment: "Superseded by microfrontends.json migration — beforeFiles rewrites reverted."

- [ ] **Update PLA-121** — change title to "[Chore] Create Vercel microfrontend group for portal zones"; update description:
  > In the Vercel dashboard: Settings → Microfrontends → Create Group. Add `playa-os-portal` (default) and `playa-os-portal-admin-members`. Deploy `main` to activate routing.

- [ ] **PLA-122** — no change needed; still valid once group is live.
