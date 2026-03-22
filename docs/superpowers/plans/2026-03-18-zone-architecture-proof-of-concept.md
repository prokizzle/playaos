# Zone Architecture Proof of Concept Implementation Plan

> **For agentic workers:** REQUIRED: Use linear-superpowers:linear-cowork to create Linear issues from this plan. Code execution happens from individual Linear issues, not directly from this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove the Vercel multi-zone architecture end-to-end by extracting the admin shell into `@playa-os/ui` and creating the first zone app (`portal-admin-members`), so the pattern can be replicated for the remaining 21 zones.

**Architecture:** The portal container (`apps/portal`) delegates `/admin/members/*` via Next.js rewrites to a standalone zone app (`apps/portal-admin-members`). The zone uses `basePath: "/admin/members"` and imports `AdminShellLayout` from `@playa-os/ui` — no duplicated layout code. Auth is enforced by the portal container's middleware; the zone receives `x-org-host` header for org resolution.

**Tech Stack:** Next.js 15, Turborepo, `@playa-os/ui` (shared layout), DaisyUI, Vercel multi-zone rewrites, `@playa-os/api-client` (tRPC), Vitest.

---

## Current State

| Item | Status |
|------|--------|
| `apps/portal` monolith | ✅ exists — serves all portal routes |
| `apps/portal/src/app/admin/layout.tsx` | ✅ DaisyUI drawer layout (stub TODOs for auth/API) |
| `apps/portal/src/app/admin/members/page.tsx` | ✅ stub (placeholder content) |
| `@playa-os/ui` | ✅ exists but empty (`export {}`) |
| Zone apps | ❌ none exist yet |
| Portal container rewrites | ❌ not configured |

**Prerequisite:** PLA-111 (Clerk rewrite of `@playa-os/auth`) should be merged before this plan, as zone layouts will use Clerk context.

---

## File Map

```
packages/ui/
├── package.json                    MODIFY — add React peer dep, add deps
├── src/
│   ├── layouts/
│   │   └── AdminShellLayout.tsx   CREATE — DaisyUI drawer layout, all zones use this
│   └── index.ts                   MODIFY — export AdminShellLayout

apps/portal/
├── next.config.ts                  MODIFY — add rewrite for /admin/members zone
└── src/app/admin/
    ├── layout.tsx                  MODIFY — use AdminShellLayout from @playa-os/ui
    └── members/
        └── page.tsx                DELETE — replaced by zone app

apps/portal-admin-members/          CREATE — new zone app
├── package.json
├── next.config.ts                  basePath: "/admin/members"
├── tsconfig.json
└── src/app/
    ├── layout.tsx                  imports AdminShellLayout from @playa-os/ui
    └── page.tsx                    members list stub
```

---

## Chunk 1: AdminShellLayout in @playa-os/ui

### Task 1: Create `AdminShellLayout` in `@playa-os/ui`

**Files:**
- Modify: `packages/ui/package.json`
- Create: `packages/ui/src/layouts/AdminShellLayout.tsx`
- Create: `packages/ui/src/layouts/AdminShellLayout.test.tsx`
- Modify: `packages/ui/src/index.ts`

The admin layout in `apps/portal/src/app/admin/layout.tsx` is a DaisyUI drawer with a sidebar, mobile hamburger nav, and `<main>` content area. Extract this into `@playa-os/ui` so every zone can import it without duplication.

The component accepts nav items, org name, and profile name as props (the caller fetches these from the API — the layout just renders them).

- [ ] **Step 1: Update `packages/ui/package.json`**

  Add React and lucide-react as peer deps, add `vitest` for tests:

  ```json
  {
    "name": "@playa-os/ui",
    "version": "0.0.0",
    "private": true,
    "type": "module",
    "main": "./src/index.ts",
    "types": "./src/index.ts",
    "exports": {
      ".": {
        "types": "./src/index.ts",
        "default": "./src/index.ts"
      }
    },
    "scripts": {
      "build": "tsc",
      "dev": "tsc --watch",
      "typecheck": "tsc --noEmit",
      "test": "vitest run"
    },
    "peerDependencies": {
      "lucide-react": ">=0.400.0",
      "next": ">=14.0.0",
      "react": ">=18.0.0"
    },
    "devDependencies": {
      "@testing-library/react": "catalog:",
      "@vitejs/plugin-react": "catalog:",
      "jsdom": "catalog:",
      "vitest": "catalog:"
    }
  }
  ```

  Then run:

  ```bash
  pnpm install
  ```

- [ ] **Step 2: Write the failing test for `AdminShellLayout`**

  Create `packages/ui/src/layouts/AdminShellLayout.test.tsx`:

  ```tsx
  import { render, screen } from "@testing-library/react";
  import { describe, expect, it } from "vitest";

  import { AdminShellLayout } from "./AdminShellLayout";

  const NAV_ITEMS = [
    { href: "/admin/members", label: "Members" },
    { href: "/admin/shifts", label: "Shifts" },
  ];

  describe("AdminShellLayout", () => {
    it("renders org name in sidebar", () => {
      render(
        <AdminShellLayout navItems={NAV_ITEMS} orgName="Test Camp" profileName="Alice">
          <div>Page content</div>
        </AdminShellLayout>,
      );
      expect(screen.getByText("Test Camp")).toBeTruthy();
    });

    it("renders nav items as links", () => {
      render(
        <AdminShellLayout navItems={NAV_ITEMS} orgName="Test Camp" profileName="Alice">
          <div>Page content</div>
        </AdminShellLayout>,
      );
      expect(screen.getByText("Members")).toBeTruthy();
      expect(screen.getByText("Shifts")).toBeTruthy();
    });

    it("renders children in main content area", () => {
      render(
        <AdminShellLayout navItems={NAV_ITEMS} orgName="Test Camp" profileName="Alice">
          <div data-testid="content">Hello world</div>
        </AdminShellLayout>,
      );
      expect(screen.getByTestId("content")).toBeTruthy();
    });

    it("renders profile name in sidebar", () => {
      render(
        <AdminShellLayout navItems={NAV_ITEMS} orgName="Test Camp" profileName="Alice">
          <div>content</div>
        </AdminShellLayout>,
      );
      expect(screen.getByText("Alice")).toBeTruthy();
    });
  });
  ```

- [ ] **Step 3: Run the test to confirm it fails**

  ```bash
  cd packages/ui && pnpm test
  ```

  Expected: FAIL — `AdminShellLayout` not found.

- [ ] **Step 4: Create `AdminShellLayout.tsx`**

  Create `packages/ui/src/layouts/AdminShellLayout.tsx`:

  ```tsx
  import Link from "next/link";
  import type { ReactNode } from "react";

  import { Menu, User } from "lucide-react";

  export interface NavItem {
    href: string;
    label: string;
  }

  export interface AdminShellLayoutProps {
    children: ReactNode;
    navItems: NavItem[];
    orgName: string;
    profileName: string;
    /** Optional link to switch to member view. Defaults to "/member". */
    memberViewHref?: string;
  }

  /**
   * Shared admin shell layout for all portal-admin-* zone apps.
   *
   * DaisyUI drawer: responsive sidebar on desktop, hamburger on mobile.
   * Zones import this and pass nav items, org name, and profile name
   * fetched from the API — no auth or data fetching happens here.
   */
  export function AdminShellLayout({
    children,
    navItems,
    orgName,
    profileName,
    memberViewHref = "/member",
  }: AdminShellLayoutProps) {
    return (
      <div className="drawer lg:drawer-open">
        <input id="admin-drawer" type="checkbox" className="drawer-toggle" />

        {/* Main content */}
        <div className="drawer-content flex flex-col">
          {/* Mobile navbar */}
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
            <div className="mb-8">
              <h1 className="font-bold text-xl">{orgName}</h1>
              <p className="text-base-content/60 text-sm">{profileName}</p>
            </div>

            <nav>
              <ul className="menu w-full">
                {navItems.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href}>{item.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="mt-8 border-t pt-4">
              <Link href={memberViewHref} className="btn btn-outline w-full">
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

- [ ] **Step 5: Run the test to confirm it passes**

  ```bash
  cd packages/ui && pnpm test
  ```

  Expected: PASS (4 tests).

- [ ] **Step 6: Update `packages/ui/src/index.ts`**

  ```typescript
  // @playa-os/ui — shared React components
  export { AdminShellLayout } from "./layouts/AdminShellLayout";
  export type { AdminShellLayoutProps, NavItem } from "./layouts/AdminShellLayout";
  ```

- [ ] **Step 7: Run typecheck**

  ```bash
  cd packages/ui && pnpm typecheck
  ```

  Expected: no errors.

- [ ] **Step 8: Commit**

  ```bash
  git add packages/ui/
  git commit -m "feat(ui): add AdminShellLayout — shared DaisyUI drawer for admin zones"
  ```

---

### Task 2: Update Portal Admin Layout to Use `AdminShellLayout`

**Files:**
- Modify: `apps/portal/src/app/admin/layout.tsx`

Replace the inline layout with `AdminShellLayout` from `@playa-os/ui`. The portal container's admin layout keeps the same `NAV_ITEMS` — it's the source of truth for what nav items all admin zones show. (Later, nav items will be fetched from a config in `@playa-os/ui` itself; for now, the container defines them.)

- [ ] **Step 1: Update `apps/portal/src/app/admin/layout.tsx`**

  ```tsx
  import { AdminShellLayout } from "@playa-os/ui";

  const NAV_ITEMS = [
    { href: "/admin", label: "Dashboard" },
    { href: "/admin/members", label: "Members" },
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

  /**
   * Admin layout — wraps all /admin/* routes in the portal container.
   *
   * TODO: Fetch org name and profile name from API using x-org-host header.
   * For now, uses placeholder values.
   */
  export default function AdminLayout({ children }: { children: React.ReactNode }) {
    const orgName = "Camp Admin";
    const profileName = "Admin User";

    return (
      <AdminShellLayout navItems={NAV_ITEMS} orgName={orgName} profileName={profileName}>
        {children}
      </AdminShellLayout>
    );
  }
  ```

- [ ] **Step 2: Run typecheck on portal**

  ```bash
  cd apps/portal && pnpm typecheck
  ```

  Expected: no errors.

- [ ] **Step 3: Run build on portal**

  ```bash
  cd ../.. && pnpm turbo run build --filter=@playa-os/portal
  ```

  Expected: build succeeds.

- [ ] **Step 4: Commit**

  ```bash
  git add apps/portal/src/app/admin/layout.tsx
  git commit -m "refactor(portal): use AdminShellLayout from @playa-os/ui in admin layout"
  ```

---

## Chunk 2: First Zone App

### Task 3: Create `apps/portal-admin-members` Zone

**Files:**
- Create: `apps/portal-admin-members/package.json`
- Create: `apps/portal-admin-members/next.config.ts`
- Create: `apps/portal-admin-members/tsconfig.json`
- Create: `apps/portal-admin-members/src/app/layout.tsx`
- Create: `apps/portal-admin-members/src/app/page.tsx`
- Create: `apps/portal-admin-members/src/app/globals.css`

Each zone is a minimal Next.js app. It has `basePath: "/admin/members"` so all its routes carry that prefix. It imports `AdminShellLayout` from `@playa-os/ui` — zero duplicated layout code.

`★ Insight ─────────────────────────────────────`
`basePath` in Next.js makes every route in the app relative to that prefix. A page at `src/app/page.tsx` becomes `/admin/members`. A page at `src/app/[id]/page.tsx` becomes `/admin/members/[id]`. The zone's Vercel deployment URL serves these prefixed paths — and the container's rewrite makes them appear to the browser as normal routes on the portal domain.
`─────────────────────────────────────────────────`

- [ ] **Step 1: Create `apps/portal-admin-members/package.json`**

  ```json
  {
    "name": "@playa-os/portal-admin-members",
    "version": "0.0.0",
    "private": true,
    "scripts": {
      "dev": "next dev --port 3010",
      "build": "next build",
      "start": "next start",
      "typecheck": "tsc --noEmit",
      "lint": "biome check src/"
    },
    "dependencies": {
      "@playa-os/api-client": "workspace:*",
      "@playa-os/auth": "workspace:*",
      "@playa-os/shared": "workspace:*",
      "@playa-os/ui": "workspace:*",
      "next": "catalog:",
      "react": "catalog:",
      "react-dom": "catalog:"
    },
    "devDependencies": {
      "@types/node": "catalog:",
      "@types/react": "catalog:",
      "@types/react-dom": "catalog:",
      "typescript": "catalog:"
    }
  }
  ```

- [ ] **Step 2: Create `apps/portal-admin-members/next.config.ts`**

  ```typescript
  import type { NextConfig } from "next";

  const nextConfig: NextConfig = {
    /**
     * basePath makes all routes in this zone relative to /admin/members.
     * The portal container rewrites /admin/members/* to this zone's URL.
     */
    basePath: "/admin/members",
    transpilePackages: ["@playa-os/ui", "@playa-os/auth", "@playa-os/api-client", "@playa-os/shared"],
  };

  export default nextConfig;
  ```

- [ ] **Step 3: Create `apps/portal-admin-members/tsconfig.json`**

  ```json
  {
    "extends": "../../packages/tsconfig.base.json",
    "compilerOptions": {
      "plugins": [{ "name": "next" }],
      "paths": {
        "@/*": ["./src/*"]
      }
    },
    "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
    "exclude": ["node_modules"]
  }
  ```

- [ ] **Step 4: Create `apps/portal-admin-members/src/app/globals.css`**

  ```css
  @import "tailwindcss";
  ```

- [ ] **Step 5: Create `apps/portal-admin-members/src/app/layout.tsx`**

  The zone's root layout provides `<html>` and `<body>`, then wraps content in `AdminShellLayout`. Org name and profile are hardcoded TODOs — will be fetched from the API via `x-org-host` header in a later task.

  ```tsx
  import type { Metadata } from "next";
  import type { ReactNode } from "react";

  import { AdminShellLayout, type NavItem } from "@playa-os/ui";

  import "./globals.css";

  export const metadata: Metadata = {
    title: "Members | PlayaOS",
  };

  /**
   * Nav items for the admin sidebar.
   *
   * All hrefs are absolute paths — they navigate within the portal container's
   * domain, not relative to the zone's basePath.
   */
  const NAV_ITEMS: NavItem[] = [
    { href: "/admin", label: "Dashboard" },
    { href: "/admin/members", label: "Members" },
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
    // TODO: Fetch org name and profile from API using x-org-host header
    const orgName = "Camp Admin";
    const profileName = "Admin User";

    return (
      <html lang="en" data-theme="light">
        <body className="min-h-screen bg-base-200">
          <AdminShellLayout navItems={NAV_ITEMS} orgName={orgName} profileName={profileName}>
            {children}
          </AdminShellLayout>
        </body>
      </html>
    );
  }
  ```

- [ ] **Step 6: Create `apps/portal-admin-members/src/app/page.tsx`**

  ```tsx
  /**
   * Members list page — /admin/members
   *
   * TODO (parity): Implement full member table via tRPC:
   * - Searchable/filterable member table
   * - Member detail view (profile, payments, shelter, shifts)
   * - Role management (promote/demote)
   * - Bulk actions (email, export)
   */
  export default function MembersPage() {
    return (
      <div>
        <div className="mb-6 flex items-center justify-between">
          <h1 className="font-bold text-2xl">Members</h1>
          <button type="button" className="btn btn-primary">
            Add Member
          </button>
        </div>

        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <p className="text-base-content/60">Member list will be loaded from the API.</p>
          </div>
        </div>
      </div>
    );
  }
  ```

- [ ] **Step 7: Install dependencies**

  ```bash
  pnpm install
  ```

  Expected: `@playa-os/portal-admin-members` added to workspace.

- [ ] **Step 8: Run typecheck on the zone**

  ```bash
  cd apps/portal-admin-members && pnpm typecheck
  ```

  Expected: no errors.

- [ ] **Step 9: Run build on the zone**

  ```bash
  cd ../.. && pnpm turbo run build --filter=@playa-os/portal-admin-members
  ```

  Expected: build succeeds. Output should show page at `/admin/members`.

- [ ] **Step 10: Commit**

  ```bash
  git add apps/portal-admin-members/
  git commit -m "feat: add portal-admin-members zone app (first Vercel zone)"
  ```

---

### Task 4: Wire Portal Container Rewrites

**Files:**
- Modify: `apps/portal/next.config.ts`

Add the rewrite so the portal container delegates `/admin/members/*` to the zone. The zone URL comes from `ZONE_ADMIN_MEMBERS_URL` env var (set on Vercel per environment).

In dev, each zone runs on its own port (e.g., zone on `localhost:3010`). In production, Vercel resolves rewrites internally without a network hop.

- [ ] **Step 1: Update `apps/portal/next.config.ts`**

  ```typescript
  import type { NextConfig } from "next";

  const nextConfig: NextConfig = {
    output: "standalone",
    transpilePackages: ["@playa-os/ui", "@playa-os/auth", "@playa-os/api-client", "@playa-os/shared"],

    async rewrites() {
      const zoneAdminMembers = process.env.ZONE_ADMIN_MEMBERS_URL;

      // In dev without zone env vars, rewrites are skipped and portal
      // serves routes itself (graceful degradation).
      if (!zoneAdminMembers) {
        return [];
      }

      return {
        beforeFiles: [
          {
            source: "/admin/members",
            destination: `${zoneAdminMembers}/admin/members`,
          },
          {
            source: "/admin/members/:path*",
            destination: `${zoneAdminMembers}/admin/members/:path*`,
          },
        ],
      };
    },
  };

  export default nextConfig;
  ```

- [ ] **Step 2: Run typecheck on portal**

  ```bash
  cd apps/portal && pnpm typecheck
  ```

  Expected: no errors.

- [ ] **Step 3: Commit**

  ```bash
  git add apps/portal/next.config.ts
  git commit -m "feat(portal): add rewrite for portal-admin-members zone"
  ```

---

### Task 5: Set Up Vercel Project for the Zone (Manual)

**Files:** (no code changes — Vercel dashboard + CLI configuration)

Each zone is a separate Vercel project linked to the same GitHub repo with its own Root Directory.

- [ ] **Step 1: Create Vercel project for the zone**

  ```bash
  cd apps/portal-admin-members
  vercel link --yes --scope <team> --project playa-os-portal-admin-members
  ```

- [ ] **Step 2: Connect to GitHub in Vercel dashboard**

  1. Go to `vercel.com/<team>/playa-os-portal-admin-members/settings/git`
  2. Connect to `feeling-mindful/playa-os`
  3. Root Directory: `apps/portal-admin-members`
  4. Build Command: `cd ../.. && pnpm turbo run build --filter=@playa-os/portal-admin-members`
  5. Install Command: `pnpm install --frozen-lockfile`

- [ ] **Step 3: Get the zone's Vercel deployment URL**

  After the first deployment, get the canonical URL:

  ```bash
  vercel ls --project playa-os-portal-admin-members
  ```

  It will look like `playa-os-portal-admin-members-<hash>.vercel.app`.

- [ ] **Step 4: Set `ZONE_ADMIN_MEMBERS_URL` on the portal container**

  ```bash
  vercel env add ZONE_ADMIN_MEMBERS_URL production --project playa-os-portal <<< "https://playa-os-portal-admin-members.vercel.app"
  ```

  Use the production URL (without trailing slash).

- [ ] **Step 5: Redeploy the portal container**

  ```bash
  vercel deploy --prod --project playa-os-portal
  ```

  Or push to `main` to trigger auto-deploy.

- [ ] **Step 6: Verify the rewrite works**

  ```bash
  curl -I https://<your-camp>.playaos.app/admin/members
  ```

  Expected: `200 OK`. The response should come from the zone (check `x-vercel-id` or `server` headers).

---

### Task 6: Remove Dead Portal Members Page

**Files:**
- Delete: `apps/portal/src/app/admin/members/page.tsx`

Once the zone's rewrite is live and verified, the portal container's own members page is unreachable (the rewrite intercepts first). Delete it to make the architecture clear.

- [ ] **Step 1: Delete the file**

  ```bash
  git rm apps/portal/src/app/admin/members/page.tsx
  ```

- [ ] **Step 2: Verify portal still builds**

  ```bash
  pnpm turbo run build --filter=@playa-os/portal
  ```

  Expected: build succeeds (the route is gone from the portal, served by zone instead).

- [ ] **Step 3: Commit**

  ```bash
  git commit -m "chore(portal): remove /admin/members page — now served by zone"
  ```

---

## Out-of-Scope (Backlog)

Discovered during planning — captured as Linear backlog issues:

- **Org name + profile from API in zone layouts** — Zone layout TODOs hardcode `orgName` and `profileName`. These should be fetched server-side from the API using the `x-org-host` header. Wire this up after auth (PLA-111) and custom domains are live.
- **Nav item config in `@playa-os/ui`** — Both portal container and all zone layouts duplicate `NAV_ITEMS`. This should live in `@playa-os/ui` as a `ADMIN_NAV_ITEMS` constant. Deduplicate when building the second zone.
- **Dev multi-zone script** — Running all zones in dev requires starting each app on its own port. A root `pnpm dev` script using `concurrently` or Turborepo should start all zones and the portal container simultaneously with the right `ZONE_*_URL` env vars.
- **Custom domain registration feature** — `docs/plans/2026-03-06-custom-domains-design.md` describes a full OpenSRS + Squarespace Connect flow for camp organizers. Not needed for infra, but a real revenue opportunity. Track as a backlog `[Feature]`.
