# Management Console Phase 1: Console Shell — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Transform the existing `(platform)` route group into the full management console with sidebar navigation, dashboard with camp cards, and proper auth flow.

**Architecture:** Evolve `src/app/(platform)` into the console shell. Add a sidebar layout component, a dashboard page with camp overview cards, `requireConsoleAuth()` utility, and update the login redirect. Reuse existing org list/create/settings pages. Use `/ui-ux-pro-max` skill for all component design decisions.

**Tech Stack:** Next.js 16 App Router, Clerk auth, Drizzle ORM, DaisyUI + Tailwind, Lucide React icons, Vitest.

---

### Task 1: Create `requireConsoleAuth()` Utility

**Files:**
- Create: `src/lib/auth/console.ts`
- Create: `src/lib/auth/console.test.ts`

**Step 1: Write the failing test**

```ts
// src/lib/auth/console.test.ts
import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn().mockResolvedValue({ userId: "clerk-user-1" }),
}));

const mockRedirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
}));

import { requireConsoleAuth } from "./console";

describe("requireConsoleAuth", () => {
  it("returns clerkUserId when authenticated", async () => {
    const result = await requireConsoleAuth();
    expect(result).toEqual({ clerkUserId: "clerk-user-1" });
  });

  it("redirects to /login when not authenticated", async () => {
    const { auth } = await import("@clerk/nextjs/server");
    vi.mocked(auth).mockResolvedValueOnce({ userId: null } as any);

    await requireConsoleAuth();
    expect(mockRedirect).toHaveBeenCalledWith("/login");
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/lib/auth/console.test.ts`
Expected: FAIL — module `./console` not found

**Step 3: Write minimal implementation**

```ts
// src/lib/auth/console.ts
import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";

/**
 * Lightweight auth for the management console.
 * Only requires a logged-in user — no org context needed.
 */
export async function requireConsoleAuth() {
  const { userId } = await auth();
  if (!userId) redirect("/login");
  return { clerkUserId: userId };
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/lib/auth/console.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/lib/auth/console.ts src/lib/auth/console.test.ts
git commit -m "feat(console): add requireConsoleAuth utility"
```

---

### Task 2: Create Console Sidebar Component

**Files:**
- Create: `src/app/(platform)/console-sidebar.tsx`

**Reference:** Use `/ui-ux-pro-max` for sidebar design. Follow existing patterns from `src/components/mobile-nav.tsx` for DaisyUI drawer patterns.

**Step 1: Write the sidebar component**

```tsx
// src/app/(platform)/console-sidebar.tsx
"use client";

import { useState } from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { CreditCard, HelpCircle, Home, Menu, Settings, Tent, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: Home },
  { href: "/orgs", label: "Camps", icon: Tent },
  { href: "/billing", label: "Billing", icon: CreditCard },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/team", label: "Team", icon: Users },
] as const;

export function ConsoleSidebar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navContent = (
    <nav className="flex flex-col gap-1 p-4" aria-label="Console navigation">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer",
              isActive
                ? "bg-primary/10 text-primary"
                : "text-base-content/70 hover:bg-base-200 hover:text-base-content",
            )}
          >
            <Icon className="h-5 w-5 shrink-0" />
            {item.label}
          </Link>
        );
      })}
      <div className="my-2 border-t border-base-300" />
      <a
        href="https://docs.playaos.app"
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-base-content/70 hover:bg-base-200 hover:text-base-content cursor-pointer"
      >
        <HelpCircle className="h-5 w-5 shrink-0" />
        Help & Docs
      </a>
    </nav>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:border-r md:border-base-300 md:bg-base-100">
        <div className="flex h-16 items-center border-b border-base-300 px-6">
          <Link href="/dashboard" className="font-bold text-lg cursor-pointer">
            Playa OS
          </Link>
        </div>
        <div className="flex-1 overflow-y-auto">{navContent}</div>
      </aside>

      {/* Mobile header + drawer */}
      <div className="sticky top-0 z-50 flex items-center gap-2 border-b border-base-300 bg-base-100 px-4 py-3 md:hidden">
        <button
          type="button"
          className="btn btn-ghost btn-square btn-sm cursor-pointer"
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation"
        >
          <Menu className="h-5 w-5" />
        </button>
        <span className="font-bold">Playa OS</span>
      </div>

      {/* Mobile overlay */}
      {mobileOpen && (
        <>
          <div
            className="fixed inset-0 z-50 bg-black/40"
            onClick={() => setMobileOpen(false)}
            onKeyDown={(e) => e.key === "Escape" && setMobileOpen(false)}
            role="button"
            tabIndex={0}
            aria-label="Close navigation"
          />
          <div className="fixed inset-y-0 left-0 z-50 w-72 bg-base-100 shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-base-300 px-6">
              <span className="font-bold text-lg">Playa OS</span>
              <button
                type="button"
                className="btn btn-ghost btn-square btn-sm cursor-pointer"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {navContent}
          </div>
        </>
      )}
    </>
  );
}
```

**Step 2: Commit**

```bash
git add src/app/\(platform\)/console-sidebar.tsx
git commit -m "feat(console): add sidebar navigation component"
```

---

### Task 3: Update Platform Layout to Use Sidebar

**Files:**
- Modify: `src/app/(platform)/layout.tsx`

**Step 1: Replace the existing layout with sidebar layout**

Replace the entire file contents:

```tsx
// src/app/(platform)/layout.tsx
import { UserButton } from "@clerk/nextjs";

import { requireConsoleAuth } from "@/lib/auth/console";

import { ConsoleSidebar } from "./console-sidebar";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireConsoleAuth();

  return (
    <div className="flex min-h-screen bg-base-200">
      <ConsoleSidebar />
      <div className="flex flex-1 flex-col">
        {/* Top bar (desktop) */}
        <header className="hidden h-16 items-center justify-end border-b border-base-300 bg-base-100 px-6 md:flex">
          <UserButton />
        </header>
        <main className="flex-1 p-6">
          <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:p-4">
            Skip to main content
          </a>
          <div id="main-content">{children}</div>
        </main>
      </div>
    </div>
  );
}
```

**Step 2: Verify the app still builds**

Run: `pnpm run build 2>&1 | tail -20` (or just check dev server)

**Step 3: Commit**

```bash
git add src/app/\(platform\)/layout.tsx
git commit -m "feat(console): update layout with sidebar and top bar"
```

---

### Task 4: Create Dashboard Page

**Files:**
- Create: `src/app/(platform)/dashboard/page.tsx`

**Step 1: Write the dashboard page**

This page shows camp cards for all orgs the user owns, with quick stats and links.

```tsx
// src/app/(platform)/dashboard/page.tsx
import Link from "next/link";

import { auth } from "@clerk/nextjs/server";
import { eq, sql } from "drizzle-orm";
import { ExternalLink, Plus, Settings } from "lucide-react";

import { db } from "@/lib/drizzle";
import { organizations, profiles } from "@/lib/drizzle/schema/schema";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

export default async function ConsoleDashboardPage() {
  const { userId } = await auth();

  const orgs = userId
    ? await db.query.organizations.findMany({
        where: eq(organizations.ownerClerkUserId, userId),
      })
    : [];

  // Get member counts per org
  const memberCounts = new Map<string, number>();
  for (const org of orgs) {
    const [row] = await db
      .select({ count: sql<number>`count(*)` })
      .from(profiles)
      .where(eq(profiles.orgId, org.id));
    memberCounts.set(org.id, Number(row?.count ?? 0));
  }

  if (orgs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <h1 className="mb-2 font-bold text-3xl">Welcome to Playa OS</h1>
        <p className="mb-8 max-w-md text-base-content/60">
          Create your first camp to get started. Set up membership, shifts, payments, and more.
        </p>
        <Link href="/orgs/new" className="btn btn-primary cursor-pointer">
          <Plus className="h-5 w-5" />
          Create your first camp
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="font-bold text-2xl">Dashboard</h1>
        <Link href="/orgs/new" className="btn btn-primary btn-sm cursor-pointer">
          <Plus className="h-4 w-4" />
          New Camp
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {orgs.map((org) => (
          <div key={org.id} className="card border border-base-300 bg-base-100 shadow-sm">
            <div className="card-body">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="card-title text-lg">{org.name}</h2>
                  <p className="text-base-content/60 text-sm">
                    {org.slug}.{BASE_DOMAIN}
                  </p>
                </div>
                <span className="badge badge-ghost badge-sm">{org.plan ?? "free"}</span>
              </div>

              <div className="mt-4 flex gap-4 text-sm">
                <div>
                  <span className="font-semibold text-lg">{memberCounts.get(org.id) ?? 0}</span>
                  <span className="ml-1 text-base-content/60">members</span>
                </div>
              </div>

              <div className="card-actions mt-4 justify-end">
                <Link
                  href={`/orgs/${org.id}/settings`}
                  className="btn btn-ghost btn-sm cursor-pointer"
                >
                  <Settings className="h-4 w-4" />
                  Settings
                </Link>
                <a
                  href={`https://${org.slug}.${BASE_DOMAIN}/admin`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-sm cursor-pointer"
                >
                  <ExternalLink className="h-4 w-4" />
                  Open Portal
                </a>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add src/app/\(platform\)/dashboard/page.tsx
git commit -m "feat(console): add dashboard page with camp cards"
```

---

### Task 5: Update Login Redirect

**Files:**
- Modify: `src/app/(auth)/login/[[...rest]]/page.tsx`

**Step 1: Read the current file**

File: `src/app/(auth)/login/[[...rest]]/page.tsx`

**Step 2: Change `fallbackRedirectUrl` from `/member/dashboard` to `/dashboard`**

```tsx
// Change this line:
fallbackRedirectUrl="/member/dashboard"
// To:
fallbackRedirectUrl="/dashboard"
```

**Step 3: Verify login page still renders**

Run dev server, navigate to `/login`, confirm it loads.

**Step 4: Commit**

```bash
git add src/app/\(auth\)/login/\[\[...rest\]\]/page.tsx
git commit -m "fix(auth): redirect login to /dashboard instead of /member/dashboard"
```

---

### Task 6: Add Preset Config for New Presets

**Files:**
- Modify: `src/lib/casl/presets.ts`
- Modify: `src/app/(platform)/orgs/new/page.tsx`
- Modify: `src/app/(platform)/orgs/new/actions.ts`

Add the missing presets from the brainstorming session: `regional_camp`, `membership`, `operations`, `lite`.

**Step 1: Update `OrgPreset` type and `buildPresetFeatures` in `src/lib/casl/presets.ts`**

Add to the `OrgPreset` type:

```ts
export type OrgPreset =
  | "theme_camp"
  | "art_car"
  | "mutant_vehicle"
  | "festival_camp"
  | "regional_camp"
  | "membership"
  | "operations"
  | "lite"
  | "other";
```

Add new cases to the switch in `buildPresetFeatures`:

```ts
    case "regional_camp":
      can("access", "ApplicationWorkflow");
      can("access", "ShelterManagement");
      can("access", "KitchenManagement");
      can("access", "BudgetManagement");
      cannot("access", "VehicleRegistration");
      cannot("access", "CrewManagement");
      cannot("access", "SummerCamp");
      break;

    case "membership":
      cannot("access", "ApplicationWorkflow");
      cannot("access", "ShelterManagement");
      cannot("access", "KitchenManagement");
      cannot("access", "BudgetManagement");
      cannot("access", "VehicleRegistration");
      cannot("access", "CrewManagement");
      cannot("access", "SummerCamp");
      break;

    case "operations":
      can("access", "BudgetManagement");
      cannot("access", "ApplicationWorkflow");
      cannot("access", "ShelterManagement");
      cannot("access", "KitchenManagement");
      cannot("access", "VehicleRegistration");
      cannot("access", "CrewManagement");
      cannot("access", "SummerCamp");
      break;

    case "lite":
      cannot("access", "ApplicationWorkflow");
      cannot("access", "ShelterManagement");
      cannot("access", "KitchenManagement");
      cannot("access", "BudgetManagement");
      cannot("access", "VehicleRegistration");
      cannot("access", "CrewManagement");
      cannot("access", "SummerCamp");
      break;
```

**Step 2: Update Zod schema in `src/app/(platform)/orgs/new/actions.ts`**

Change the preset enum:

```ts
  preset: z.enum([
    "theme_camp", "art_car", "mutant_vehicle", "festival_camp",
    "regional_camp", "membership", "operations", "lite", "other",
  ]),
```

**Step 3: Update PRESETS array in `src/app/(platform)/orgs/new/page.tsx`**

Add the new presets to the `PRESETS` array:

```ts
  {
    id: "regional_camp",
    label: "Regional Burn Camp",
    description: "Like a BM camp without SAP and caravans",
    features: ["Applications", "Shelters", "Shifts", "Kitchen", "Payments", "Documents"],
  },
  {
    id: "membership",
    label: "Membership Only",
    description: "Just member management and dues",
    features: ["Members", "Payments", "Communication"],
  },
  {
    id: "operations",
    label: "Operations",
    description: "Shifts, tasks, inventory, and budget",
    features: ["Shifts", "Tasks", "Inventory", "Budget"],
  },
  {
    id: "lite",
    label: "Lite",
    description: "Membership, dues, and basic communication",
    features: ["Members", "Payments", "Communication"],
  },
```

**Step 4: Run existing tests**

Run: `pnpm test -- src/app/(platform)/orgs/new/actions.test.ts`
Expected: PASS (existing tests use `theme_camp` which is unchanged)

**Step 5: Commit**

```bash
git add src/lib/casl/presets.ts src/app/\(platform\)/orgs/new/actions.ts src/app/\(platform\)/orgs/new/page.tsx
git commit -m "feat(console): add regional_camp, membership, operations, lite presets"
```

---

### Task 7: Create Billing Placeholder Page

**Files:**
- Create: `src/app/(platform)/billing/page.tsx`
- Create: `src/config/plans.ts`

**Step 1: Create plan definitions**

```ts
// src/config/plans.ts
export interface PlanDefinition {
  id: string;
  name: string;
  description: string;
  maxMembers: number;
  maxAdmins: number;
  maxCamps: number;
  maxBroadcasts: number;
  customDomain: boolean;
  support: string;
}

export const PLANS: Record<string, PlanDefinition> = {
  free: {
    id: "free",
    name: "Free",
    description: "Get started with the basics",
    maxMembers: 25,
    maxAdmins: 1,
    maxCamps: 1,
    maxBroadcasts: 100,
    customDomain: false,
    support: "Community",
  },
  pro: {
    id: "pro",
    name: "Pro",
    description: "For growing camps",
    maxMembers: 150,
    maxAdmins: 5,
    maxCamps: 3,
    maxBroadcasts: 1000,
    customDomain: true,
    support: "Email",
  },
  scale: {
    id: "scale",
    name: "Scale",
    description: "For large organizations",
    maxMembers: Infinity,
    maxAdmins: Infinity,
    maxCamps: 10,
    maxBroadcasts: Infinity,
    customDomain: true,
    support: "Priority",
  },
};
```

**Step 2: Create billing page**

```tsx
// src/app/(platform)/billing/page.tsx
import { auth } from "@clerk/nextjs/server";
import { eq, sql } from "drizzle-orm";
import { Check, Minus } from "lucide-react";

import { PLANS } from "@/config/plans";
import { db } from "@/lib/drizzle";
import { organizations, profiles } from "@/lib/drizzle/schema/schema";

export default async function BillingPage() {
  const { userId } = await auth();

  const orgs = userId
    ? await db.query.organizations.findMany({
        where: eq(organizations.ownerClerkUserId, userId),
        columns: { id: true, name: true, plan: true },
      })
    : [];

  const currentPlan = orgs[0]?.plan ?? "free";

  // Get total member count across all orgs
  let totalMembers = 0;
  for (const org of orgs) {
    const [row] = await db
      .select({ count: sql<number>`count(*)` })
      .from(profiles)
      .where(eq(profiles.orgId, org.id));
    totalMembers += Number(row?.count ?? 0);
  }

  const plan = PLANS[currentPlan] ?? PLANS.free;

  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Billing</h1>

      {/* Current plan */}
      <div className="card mb-8 border border-base-300 bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title">Current Plan: {plan.name}</h2>
          <p className="text-base-content/60">{plan.description}</p>

          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <p className="text-base-content/60 text-sm">Members</p>
              <p className="font-semibold text-lg">
                {totalMembers} / {plan.maxMembers === Infinity ? "Unlimited" : plan.maxMembers}
              </p>
            </div>
            <div>
              <p className="text-base-content/60 text-sm">Camps</p>
              <p className="font-semibold text-lg">
                {orgs.length} / {plan.maxCamps}
              </p>
            </div>
            <div>
              <p className="text-base-content/60 text-sm">Admins</p>
              <p className="font-semibold text-lg">
                {plan.maxAdmins === Infinity ? "Unlimited" : plan.maxAdmins}
              </p>
            </div>
            <div>
              <p className="text-base-content/60 text-sm">Custom Domain</p>
              <p className="font-semibold text-lg">{plan.customDomain ? "Yes" : "No"}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Plan comparison */}
      <h2 className="mb-4 font-semibold text-lg">Compare Plans</h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {Object.values(PLANS).map((p) => (
          <div
            key={p.id}
            className={`card border bg-base-100 shadow-sm ${
              p.id === currentPlan ? "border-primary" : "border-base-300"
            }`}
          >
            <div className="card-body">
              <h3 className="card-title">{p.name}</h3>
              <p className="text-base-content/60 text-sm">{p.description}</p>
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-success" />
                  {p.maxMembers === Infinity ? "Unlimited" : p.maxMembers} members
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-success" />
                  {p.maxAdmins === Infinity ? "Unlimited" : p.maxAdmins} admins
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-success" />
                  {p.maxCamps} camps
                </li>
                <li className="flex items-center gap-2">
                  {p.customDomain ? (
                    <Check className="h-4 w-4 text-success" />
                  ) : (
                    <Minus className="h-4 w-4 text-base-content/30" />
                  )}
                  Custom domain
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-success" />
                  {p.support} support
                </li>
              </ul>
              <div className="card-actions mt-4">
                {p.id === currentPlan ? (
                  <span className="badge badge-primary">Current plan</span>
                ) : (
                  <button type="button" className="btn btn-outline btn-sm cursor-pointer" disabled>
                    {Object.keys(PLANS).indexOf(p.id) > Object.keys(PLANS).indexOf(currentPlan)
                      ? "Upgrade"
                      : "Downgrade"}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
```

**Step 3: Commit**

```bash
git add src/config/plans.ts src/app/\(platform\)/billing/page.tsx
git commit -m "feat(console): add billing page with plan comparison"
```

---

### Task 8: Create Settings and Team Placeholder Pages

**Files:**
- Create: `src/app/(platform)/settings/page.tsx`
- Create: `src/app/(platform)/team/page.tsx`

**Step 1: Create settings page**

```tsx
// src/app/(platform)/settings/page.tsx
import { UserProfile } from "@clerk/nextjs";

export default function ConsoleSettingsPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Account Settings</h1>
      <UserProfile
        appearance={{
          elements: {
            rootBox: "w-full",
            card: "shadow-sm border border-base-300",
          },
        }}
      />
    </div>
  );
}
```

**Step 2: Create team placeholder page**

```tsx
// src/app/(platform)/team/page.tsx
import { Users } from "lucide-react";

export default function TeamPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Team</h1>
      <div className="card border border-base-300 bg-base-100 shadow-sm">
        <div className="card-body items-center py-16 text-center">
          <Users className="mb-4 h-12 w-12 text-base-content/30" />
          <h2 className="font-semibold text-lg">Team management coming soon</h2>
          <p className="max-w-sm text-base-content/60">
            Invite collaborators to help manage your camps at the platform level.
          </p>
        </div>
      </div>
    </div>
  );
}
```

**Step 3: Commit**

```bash
git add src/app/\(platform\)/settings/page.tsx src/app/\(platform\)/team/page.tsx
git commit -m "feat(console): add settings and team placeholder pages"
```

---

### Task 9: Lint and Build Verification

**Step 1: Run linter**

Run: `npx biome check src/app/\(platform\) src/lib/auth/console.ts src/config/plans.ts`
Fix any issues with: `npx biome check --write ...`

**Step 2: Run all tests**

Run: `pnpm test`
Expected: All pass (including existing `actions.test.ts`)

**Step 3: Build check**

Run: `pnpm run build 2>&1 | tail -30`
Expected: Builds without errors

**Step 4: Final commit if any lint fixes**

```bash
git add -A
git commit -m "chore: lint fixes for console shell"
```

---

## Summary of Changes

| Change | Type |
|--------|------|
| `src/lib/auth/console.ts` | New — lightweight auth utility |
| `src/lib/auth/console.test.ts` | New — test for auth utility |
| `src/app/(platform)/console-sidebar.tsx` | New — sidebar nav component |
| `src/app/(platform)/layout.tsx` | Modified — sidebar layout |
| `src/app/(platform)/dashboard/page.tsx` | New — camp cards dashboard |
| `src/app/(platform)/billing/page.tsx` | New — plan comparison |
| `src/app/(platform)/settings/page.tsx` | New — Clerk UserProfile embed |
| `src/app/(platform)/team/page.tsx` | New — placeholder |
| `src/config/plans.ts` | New — plan tier definitions |
| `src/lib/casl/presets.ts` | Modified — 4 new presets |
| `src/app/(platform)/orgs/new/page.tsx` | Modified — new preset cards |
| `src/app/(platform)/orgs/new/actions.ts` | Modified — new preset in Zod schema |
| `src/app/(auth)/login/[[...rest]]/page.tsx` | Modified — redirect to `/dashboard` |

## Design References

- Use `/ui-ux-pro-max` skill for any component design decisions during implementation
- Style: Data-Dense Dashboard — clean grid layouts, KPI cards, space-efficient
- Components: DaisyUI + Tailwind (match existing portal conventions)
- Icons: Lucide React
- Accessibility: WCAG AA, keyboard nav, skip links, focus rings, `cursor-pointer` on clickables
- Responsive: 375px, 768px, 1024px, 1440px breakpoints
