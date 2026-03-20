# Bookkeeping Section Implementation Plan

> **For agentic workers:** REQUIRED: Use linear-superpowers:linear-cowork to create Linear issues from this plan. Code execution happens from individual Linear issues, not directly from this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Bookkeeping section to the admin portal for multi-year financial management, year lifecycle operations, and comprehensive xlsx/Google Sheets export.

**Architecture:** This is primarily a reorganization. Year lifecycle logic already exists in `admin/settings/years/` — we move it to a dedicated Bookkeeping section with enhanced summary dashboards, Finance page gating, and xlsx export. Export data aggregation builds on existing patterns in `admin/export/actions.ts`.

**Tech Stack:** Next.js Server Components, Drizzle ORM, ExcelJS (new dependency), existing SheetDB integration, DaisyUI, existing Design by Contract (`@/lib/contracts/camp-year-status.ts`)

---

## File Map

### New Files
- `src/app/(app)/(portal)/admin/bookkeeping/page.tsx` — Active Year dashboard
- `src/app/(app)/(portal)/admin/bookkeeping/actions.ts` — Bookkeeping server actions (activate year, close year)
- `src/app/(app)/(portal)/admin/bookkeeping/archive/page.tsx` — Year Archive list
- `src/app/(app)/(portal)/admin/bookkeeping/archive/[year]/page.tsx` — Read-only year detail
- `src/app/(app)/(portal)/admin/bookkeeping/setup/page.tsx` — Planning year setup
- `src/app/(app)/(portal)/admin/bookkeeping/components/year-summary-cards.tsx` — Reusable summary cards
- `src/app/(app)/(portal)/admin/bookkeeping/components/no-active-year-banner.tsx` — Empty state banner
- `src/app/(app)/(portal)/admin/bookkeeping/components/export-button.tsx` — Export dropdown (xlsx + Sheets)
- `src/app/(app)/(portal)/admin/bookkeeping/export-actions.ts` — Export data aggregation
- `src/lib/queries/active-year.ts` — Shared `getActiveYear()` helper
- `src/lib/queries/active-year.test.ts` — Tests for active year helper
- `src/app/(app)/(portal)/admin/bookkeeping/actions.test.ts` — Tests for bookkeeping actions
- `src/app/(app)/(portal)/admin/bookkeeping/export-actions.test.ts` — Tests for export aggregation

### Modified Files
- `src/components/admin-nav.tsx` — Add Bookkeeping section, make Year Setup dynamic
- `src/lib/cache/invalidate.ts` — Add `adminBookkeeping` invalidation
- `src/app/(app)/(portal)/admin/payments/page.tsx` — Add active year gating
- `src/app/(app)/(portal)/admin/dues/page.tsx` — Add active year gating
- `src/app/(app)/(portal)/admin/budget/page.tsx` — Add active year gating
- `src/app/(app)/(portal)/admin/vendors/page.tsx` — Add active year gating
- `package.json` — Add `exceljs` dependency

---

## Chunk 1: Foundation — Active Year Helper + Finance Page Gating

### Task 1: Add `getActiveYear()` query helper

**Files:**
- Create: `src/lib/queries/active-year.ts`
- Create: `src/lib/queries/active-year.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// src/lib/queries/active-year.test.ts
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      campYears: {
        findFirst: vi.fn(),
      },
    },
  },
}));

import { db } from "@/lib/drizzle";
import { getActiveYear } from "./active-year";

describe("getActiveYear", () => {
  it("returns the active year row when one exists", async () => {
    vi.mocked(db.query.campYears.findFirst).mockResolvedValue({
      year: 2026,
      status: "active",
      orgId: "org-1",
      startedAt: "2026-01-01",
      finalizedAt: null,
      rolledFromYear: 2025,
      lessonsLearned: null,
      createdAt: "2026-01-01",
    });

    const result = await getActiveYear("org-1");
    expect(result).toMatchObject({ year: 2026, status: "active" });
  });

  it("returns null when no active year exists", async () => {
    vi.mocked(db.query.campYears.findFirst).mockResolvedValue(undefined);

    const result = await getActiveYear("org-1");
    expect(result).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- active-year`
Expected: FAIL — module not found

- [ ] **Step 3: Write minimal implementation**

```typescript
// src/lib/queries/active-year.ts
import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { campYears } from "@/lib/drizzle/schema/schema";

/**
 * Get the active camp year for an org. Returns null if no year is active.
 * Used by Finance pages to gate operations and by Bookkeeping for the dashboard.
 */
export async function getActiveYear(orgId: string) {
  const row = await db.query.campYears.findFirst({
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "active")),
  });
  return row ?? null;
}

/**
 * Get the planning camp year for an org. Returns null if no year is in planning.
 * Used by Bookkeeping to show the Year Setup page.
 */
export async function getPlanningYear(orgId: string) {
  const row = await db.query.campYears.findFirst({
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "planning")),
  });
  return row ?? null;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test -- active-year`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/queries/active-year.ts src/lib/queries/active-year.test.ts
git commit -m "feat(bookkeeping): add getActiveYear and getPlanningYear query helpers"
```

### Task 2: Add NoActiveYearBanner component

**Files:**
- Create: `src/app/(app)/(portal)/admin/bookkeeping/components/no-active-year-banner.tsx`

- [ ] **Step 1: Create the component**

```typescript
// src/app/(app)/(portal)/admin/bookkeeping/components/no-active-year-banner.tsx
import Link from "next/link";
import { AlertTriangle } from "lucide-react";

interface NoActiveYearBannerProps {
  hasPlanningYear: boolean;
}

export function NoActiveYearBanner({ hasPlanningYear }: NoActiveYearBannerProps) {
  return (
    <div className="alert alert-warning">
      <AlertTriangle className="h-5 w-5" />
      <div>
        <h3 className="font-bold">No Active Camp Year</h3>
        <p className="text-sm">
          {hasPlanningYear
            ? "A camp year is being prepared. Activate it from Bookkeeping to start operations."
            : "No camp year is active or in planning. Go to Bookkeeping to review past years."}
        </p>
      </div>
      <Link
        href={hasPlanningYear ? "/admin/bookkeeping/setup" : "/admin/bookkeeping/archive"}
        className="btn btn-sm btn-warning"
      >
        {hasPlanningYear ? "Go to Year Setup" : "View Archive"}
      </Link>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/(app)/(portal)/admin/bookkeeping/components/no-active-year-banner.tsx
git commit -m "feat(bookkeeping): add NoActiveYearBanner component"
```

### Task 3: Gate Finance pages behind active year

**Files:**
- Modify: `src/app/(app)/(portal)/admin/payments/page.tsx`
- Modify: `src/app/(app)/(portal)/admin/dues/page.tsx`
- Modify: `src/app/(app)/(portal)/admin/budget/page.tsx`
- Modify: `src/app/(app)/(portal)/admin/vendors/page.tsx`

For each Finance page, add this pattern near the top of the page component, after auth:

```typescript
import { getActiveYear } from "@/lib/queries/active-year";
import { getPlanningYear } from "@/lib/queries/active-year";
import { NoActiveYearBanner } from "@/app/(app)/(portal)/admin/bookkeeping/components/no-active-year-banner";

// Inside the page component, after requireOrgContext():
const activeYear = await getActiveYear(orgId);
if (!activeYear) {
  const planningYear = await getPlanningYear(orgId);
  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">{pageTitle}</h1>
      <NoActiveYearBanner hasPlanningYear={!!planningYear} />
    </div>
  );
}
```

- [ ] **Step 1: Add gating to Payments page** — read file, add imports and early return
- [ ] **Step 2: Add gating to Dues page**
- [ ] **Step 3: Add gating to Budget page**
- [ ] **Step 4: Add gating to Vendors page**
- [ ] **Step 5: Run build to verify no type errors**

Run: `pnpm run build`

- [ ] **Step 6: Commit**

```bash
git add src/app/(app)/(portal)/admin/payments/page.tsx \
       src/app/(app)/(portal)/admin/dues/page.tsx \
       src/app/(app)/(portal)/admin/budget/page.tsx \
       src/app/(app)/(portal)/admin/vendors/page.tsx
git commit -m "feat(bookkeeping): gate Finance pages behind active camp year"
```

---

## Chunk 2: Bookkeeping Navigation + Active Year Dashboard

### Task 4: Add Bookkeeping section to admin nav

**Files:**
- Modify: `src/components/admin-nav.tsx`

Add a new "Bookkeeping" section after "Finance" in the `navSections` array. The "[Year] Setup" item is dynamic — it needs the planning year number passed as a prop.

- [ ] **Step 1: Add `planningYear` prop to `AdminNavProps`**

```typescript
interface AdminNavProps {
  adminRoles: string[];
  isFullAdmin?: boolean;
  planningYear?: number | null; // Year number if a planning year exists
}
```

- [ ] **Step 2: Add Bookkeeping section to `navSections`**

The nav sections array is static, so the dynamic "[Year] Setup" item needs to be added inside the component render. Add the Bookkeeping section after Finance with items:
- `/admin/bookkeeping` — "Active Year" (icon: `BookOpen`, requiredRole: "finance")
- `/admin/bookkeeping/archive` — "Year Archive" (icon: `Archive`, requiredRole: "finance")
- `/admin/bookkeeping/setup` — `${planningYear} Setup` (icon: `Settings`, requiredRole: "finance") — only when `planningYear` is set

Import `Archive` and `BookOpen` from lucide-react.

- [ ] **Step 3: Pass `planningYear` from admin layout**

In `src/app/(app)/(portal)/admin/layout.tsx`, query for the planning year and pass it to `AdminNav`:

```typescript
import { getPlanningYear } from "@/lib/queries/active-year";

// After orgId is available:
const planningYearRow = await getPlanningYear(orgId);

// In the JSX:
<AdminNav
  adminRoles={effectiveRoles}
  isFullAdmin={isFullAdmin}
  planningYear={planningYearRow?.year ?? null}
/>
```

- [ ] **Step 4: Run build to verify**

Run: `pnpm run build`

- [ ] **Step 5: Commit**

```bash
git add src/components/admin-nav.tsx src/app/(app)/(portal)/admin/layout.tsx
git commit -m "feat(bookkeeping): add Bookkeeping section to admin nav with dynamic Year Setup"
```

### Task 5: Add cache invalidation for Bookkeeping

**Files:**
- Modify: `src/lib/cache/invalidate.ts`

- [ ] **Step 1: Add bookkeeping invalidation entries**

```typescript
adminBookkeeping: () => {
  revalidatePath("/admin/bookkeeping");
  revalidatePath("/admin/bookkeeping/archive");
  revalidatePath("/admin/bookkeeping/setup");
},
```

- [ ] **Step 2: Commit**

```bash
git add src/lib/cache/invalidate.ts
git commit -m "feat(bookkeeping): add cache invalidation for bookkeeping pages"
```

### Task 6: Create Year Summary Cards component

**Files:**
- Create: `src/app/(app)/(portal)/admin/bookkeeping/components/year-summary-cards.tsx`

Reusable server component that displays financial summary for a given year. Queries the existing DB views.

- [ ] **Step 1: Create the component**

```typescript
// src/app/(app)/(portal)/admin/bookkeeping/components/year-summary-cards.tsx
import { and, count, eq, sql, sum } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import {
  budgetItems,
  duesPayments,
  profiles,
  vendorPayments,
  vendors,
} from "@/lib/drizzle/schema/schema";

interface YearSummaryCardsProps {
  orgId: string;
  year: number;
}

export async function YearSummaryCards({ orgId, year }: YearSummaryCardsProps) {
  // Parallel data fetching
  const [duesData, budgetData, vendorData, memberCount] = await Promise.all([
    // Total dues revenue
    db
      .select({
        totalPaid: sql<number>`coalesce(sum(case when status = 'paid' then amount else 0 end), 0)`,
        totalPending: sql<number>`coalesce(sum(case when status = 'pending' then amount else 0 end), 0)`,
        paidCount: sql<number>`count(case when status = 'paid' then 1 end)`,
      })
      .from(duesPayments)
      .where(and(eq(duesPayments.year, year), eq(duesPayments.orgId, orgId)))
      .then((r) => r[0]),

    // Budget totals
    db
      .select({
        totalBudgeted: sql<number>`coalesce(sum(amount), 0)`,
        totalSpent: sql<number>`coalesce(sum(spent), 0)`,
      })
      .from(budgetItems)
      .where(and(eq(budgetItems.year, year), eq(budgetItems.orgId, orgId)))
      .then((r) => r[0]),

    // Vendor totals
    db
      .select({
        totalQuoted: sql<number>`coalesce(sum(${vendors.quoteAmount}), 0)`,
        totalPaid: sql<number>`coalesce(sum(${vendorPayments.amount}), 0)`,
      })
      .from(vendors)
      .leftJoin(vendorPayments, eq(vendors.id, vendorPayments.vendorId))
      .where(and(eq(vendors.year, year), eq(vendors.orgId, orgId)))
      .then((r) => r[0]),

    // Member count for this year
    db
      .select({ value: count() })
      .from(profiles)
      .where(eq(profiles.orgId, orgId))
      .then((r) => r[0]?.value ?? 0),
  ]);

  const budgetRemaining = (budgetData?.totalBudgeted ?? 0) - (budgetData?.totalSpent ?? 0);
  const vendorOutstanding = (vendorData?.totalQuoted ?? 0) - (vendorData?.totalPaid ?? 0);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="stat bg-base-200 rounded-box">
        <div className="stat-title">Dues Revenue</div>
        <div className="stat-value text-success">${Number(duesData?.totalPaid ?? 0).toLocaleString()}</div>
        <div className="stat-desc">${Number(duesData?.totalPending ?? 0).toLocaleString()} pending</div>
      </div>

      <div className="stat bg-base-200 rounded-box">
        <div className="stat-title">Budget</div>
        <div className="stat-value">${Number(budgetData?.totalBudgeted ?? 0).toLocaleString()}</div>
        <div className="stat-desc">
          ${Number(budgetData?.totalSpent ?? 0).toLocaleString()} spent &middot; ${budgetRemaining.toLocaleString()} remaining
        </div>
      </div>

      <div className="stat bg-base-200 rounded-box">
        <div className="stat-title">Vendors</div>
        <div className="stat-value">${Number(vendorData?.totalPaid ?? 0).toLocaleString()}</div>
        <div className="stat-desc">${vendorOutstanding.toLocaleString()} outstanding</div>
      </div>

      <div className="stat bg-base-200 rounded-box">
        <div className="stat-title">Members</div>
        <div className="stat-value">{memberCount}</div>
        <div className="stat-desc">{duesData?.paidCount ?? 0} dues paid</div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/(app)/(portal)/admin/bookkeeping/components/year-summary-cards.tsx
git commit -m "feat(bookkeeping): add YearSummaryCards component with parallel data fetching"
```

### Task 7: Create Active Year page

**Files:**
- Create: `src/app/(app)/(portal)/admin/bookkeeping/page.tsx`

- [ ] **Step 1: Create the page**

Server component that:
1. Calls `requireOrgContext()` + checks finance role
2. Calls `getActiveYear(orgId)` — if null, shows `NoActiveYearBanner`
3. If active, renders `YearSummaryCards` + "Close Year" and "Export" buttons

```typescript
// src/app/(app)/(portal)/admin/bookkeeping/page.tsx
import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

import { requireOrgContext } from "@/lib/auth/clerk";
import { hasAdminRole } from "@/lib/auth/roles";
import { getActiveYear, getPlanningYear } from "@/lib/queries/active-year";

import { NoActiveYearBanner } from "./components/no-active-year-banner";
import { YearSummaryCards } from "./components/year-summary-cards";

export const metadata: Metadata = {
  title: "Active Year | Bookkeeping",
};

export default async function BookkeepingPage() {
  const { orgId, role } = await requireOrgContext();

  if (!hasAdminRole(role, "finance")) {
    redirect("/admin/dashboard");
  }

  const activeYear = await getActiveYear(orgId);

  if (!activeYear) {
    const planningYear = await getPlanningYear(orgId);
    return (
      <div className="container space-y-6 py-6">
        <h1 className="font-bold text-2xl">Bookkeeping</h1>
        <NoActiveYearBanner hasPlanningYear={!!planningYear} />
      </div>
    );
  }

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Active Year: {activeYear.year}</h1>
          <p className="text-base-content/70">Financial overview for the current camp year.</p>
        </div>
        <div className="flex gap-2">
          {/* Export and Close Year buttons — added in later tasks */}
        </div>
      </div>

      <Suspense fallback={<div className="skeleton h-32 w-full" />}>
        <YearSummaryCards orgId={orgId} year={activeYear.year} />
      </Suspense>
    </div>
  );
}
```

Note: Check if `hasAdminRole` exists in `@/lib/auth/roles`. If not, inline the check: `if (!["admin", "super_admin"].includes(role ?? "") && !adminRoles.includes("finance"))`. Read existing Finance pages for the exact pattern used.

- [ ] **Step 2: Run build to verify**

Run: `pnpm run build`

- [ ] **Step 3: Commit**

```bash
git add src/app/(app)/(portal)/admin/bookkeeping/page.tsx
git commit -m "feat(bookkeeping): add Active Year dashboard page"
```

---

## Chunk 3: Year Archive + Year Setup Pages

### Task 8: Create Year Archive list page

**Files:**
- Create: `src/app/(app)/(portal)/admin/bookkeeping/archive/page.tsx`

- [ ] **Step 1: Create the page**

Server component listing all finalized years. Pattern follows existing `admin/settings/years/page.tsx` but filtered to finalized years only. Each row links to `/admin/bookkeeping/archive/[year]`.

Table columns: Year, Revenue (sum of paid dues), Budget Total, Vendor Total, Finalized Date, Actions (View link).

- [ ] **Step 2: Run build to verify**
- [ ] **Step 3: Commit**

```bash
git add src/app/(app)/(portal)/admin/bookkeeping/archive/page.tsx
git commit -m "feat(bookkeeping): add Year Archive list page"
```

### Task 9: Create Year Archive detail page

**Files:**
- Create: `src/app/(app)/(portal)/admin/bookkeeping/archive/[year]/page.tsx`

- [ ] **Step 1: Create the page**

Server component showing read-only financial summary for a finalized year. Reuses `YearSummaryCards`. Validates the year param exists and is finalized. Includes Export button (wired in later task).

- [ ] **Step 2: Run build to verify**
- [ ] **Step 3: Commit**

```bash
git add "src/app/(app)/(portal)/admin/bookkeeping/archive/[year]/page.tsx"
git commit -m "feat(bookkeeping): add Year Archive detail page with summary cards"
```

### Task 10: Create Year Setup page

**Files:**
- Create: `src/app/(app)/(portal)/admin/bookkeeping/setup/page.tsx`

- [ ] **Step 1: Create the page**

Server component for the planning year. If no planning year exists, redirect to `/admin/bookkeeping`.

Displays:
- Year number and `rolledFromYear` reference
- Fee tiers for this year (editable — reuse existing fee tier editing pattern from `admin/settings/fees/`)
- Pricing windows for this year (editable)
- "Activate Year" button

The fee tier and pricing window editing can link to the existing Settings pages (which remain always accessible) rather than duplicating the edit UI. The Setup page can show read-only summaries with "Edit in Settings" links.

- [ ] **Step 2: Run build to verify**
- [ ] **Step 3: Commit**

```bash
git add src/app/(app)/(portal)/admin/bookkeeping/setup/page.tsx
git commit -m "feat(bookkeeping): add Year Setup page for planning year activation"
```

### Task 11: Create Bookkeeping server actions

**Files:**
- Create: `src/app/(app)/(portal)/admin/bookkeeping/actions.ts`
- Create: `src/app/(app)/(portal)/admin/bookkeeping/actions.test.ts`

- [ ] **Step 1: Write failing tests**

Test `activateYear` and `closeYear` actions:
- `activateYear`: validates planning → active transition, blocks if another active year exists
- `closeYear`: validates active → finalized transition, calls `rollover_year` RPC

Mock `@/lib/drizzle`, `@/lib/auth/clerk`, `@/lib/cache`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test -- bookkeeping/actions`

- [ ] **Step 3: Implement actions**

```typescript
// src/app/(app)/(portal)/admin/bookkeeping/actions.ts
"use server";

import { and, eq, sql } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { assertValidCampYearTransition, type CampYearStatus, requires } from "@/lib/contracts";
import { db } from "@/lib/drizzle";
import { campYears } from "@/lib/drizzle/schema/schema";
import { ConflictError, NotFoundError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import { getActiveYear } from "@/lib/queries/active-year";

export async function activateYear(year: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // Check no other year is active
      const currentActive = await getActiveYear(orgId);
      if (currentActive) {
        throw new ConflictError(`Year ${currentActive.year} is already active. Finalize it first.`);
      }

      // Get the year to activate
      const row = await db.query.campYears.findFirst({
        where: and(eq(campYears.year, year), eq(campYears.orgId, orgId)),
      });
      if (!row) throw new NotFoundError(`Camp year ${year}`);

      assertValidCampYearTransition(row.status as CampYearStatus, "active");

      await db
        .update(campYears)
        .set({ status: "active", startedAt: new Date().toISOString() })
        .where(and(eq(campYears.year, year), eq(campYears.orgId, orgId)));

      invalidate.adminBookkeeping();
      invalidate.settingsYears();
    },
    { action: "activateYear", extra: { year } },
  );
}

export async function closeYear(year: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const row = await db.query.campYears.findFirst({
        where: and(eq(campYears.year, year), eq(campYears.orgId, orgId)),
      });
      if (!row) throw new NotFoundError(`Camp year ${year}`);

      assertValidCampYearTransition(row.status as CampYearStatus, "finalized");

      // Finalize the year
      await db
        .update(campYears)
        .set({ status: "finalized", finalizedAt: new Date().toISOString() })
        .where(and(eq(campYears.year, year), eq(campYears.orgId, orgId)));

      // Rollover to next year in planning state
      await db.execute(sql`SELECT rollover_year(${year}, ${year + 1})`);

      invalidate.adminBookkeeping();
      invalidate.settingsYears();
    },
    { action: "closeYear", extra: { year } },
  );
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test -- bookkeeping/actions`

- [ ] **Step 5: Commit**

```bash
git add src/app/(app)/(portal)/admin/bookkeeping/actions.ts \
       src/app/(app)/(portal)/admin/bookkeeping/actions.test.ts
git commit -m "feat(bookkeeping): add activateYear and closeYear server actions with tests"
```

---

## Chunk 4: Export — xlsx + Google Sheets

### Task 12: Install exceljs dependency

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Install exceljs**

Run: `pnpm add exceljs`

- [ ] **Step 2: Commit**

```bash
git add package.json pnpm-lock.yaml
git commit -m "chore: add exceljs dependency for bookkeeping xlsx export"
```

### Task 13: Create export data aggregation

**Files:**
- Create: `src/app/(app)/(portal)/admin/bookkeeping/export-actions.ts`
- Create: `src/app/(app)/(portal)/admin/bookkeeping/export-actions.test.ts`

- [ ] **Step 1: Write failing test for data aggregation**

Test `getYearExportData(orgId, year)` — returns an object with named datasets for each export tab. Mock the DB queries.

- [ ] **Step 2: Implement `getYearExportData`**

Server action that fetches all data for a year across every admin domain:
- Summary (aggregated totals)
- Members (profiles with camp year data)
- Dues Transactions (from `duesPayments`)
- Fee Tiers (from `feeTiers`)
- Budget (from `budgetItems`)
- Vendors + Vendor Payments
- Scholarships
- Shelters + Assignments (feature-gated: `ShelterManagement`)
- Inventory
- Shifts + Signups
- Packing List
- Tickets
- Early Arrival (SAP)
- Kitchen data (feature-gated: `KitchenManagement`) — Menu Items, Kitchen Inventory, Procurement

Use `Promise.all()` for parallel fetching. Check `getCampFeatures()` for feature gates.

Pattern: Follow existing `admin/export/actions.ts` for query structure.

- [ ] **Step 3: Run tests**

Run: `pnpm test -- export-actions`

- [ ] **Step 4: Commit**

```bash
git add src/app/(app)/(portal)/admin/bookkeeping/export-actions.ts \
       src/app/(app)/(portal)/admin/bookkeeping/export-actions.test.ts
git commit -m "feat(bookkeeping): add year export data aggregation across all admin domains"
```

### Task 14: Create xlsx generation and export button

**Files:**
- Create: `src/app/(app)/(portal)/admin/bookkeeping/components/export-button.tsx`

- [ ] **Step 1: Create export button component**

Client component with a dropdown:
- "Download .xlsx" — calls a server action to get data, generates xlsx client-side via exceljs, triggers download
- "Export to Google Sheets" — calls existing SheetDB sync pattern (or a new server action)

The xlsx generation creates a workbook with one sheet per data category. Each sheet has headers and formatted data.

```typescript
"use client";

import { useState } from "react";
import { Download, FileSpreadsheet, Loader2 } from "lucide-react";

interface ExportButtonProps {
  year: number;
}

export function ExportButton({ year }: ExportButtonProps) {
  const [isExporting, setIsExporting] = useState(false);

  async function handleXlsxExport() {
    setIsExporting(true);
    try {
      // Fetch data via API route (server actions can't return large payloads efficiently)
      const res = await fetch(`/api/admin/bookkeeping/export?year=${year}`);
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `bookkeeping-${year}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      // Handle error — show toast
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <div className="dropdown dropdown-end">
      <button type="button" tabIndex={0} className="btn btn-outline btn-sm" disabled={isExporting}>
        {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        Export
      </button>
      <ul tabIndex={0} className="dropdown-content menu bg-base-200 rounded-box z-10 w-52 p-2 shadow">
        <li>
          <button type="button" onClick={handleXlsxExport}>
            <FileSpreadsheet className="h-4 w-4" />
            Download .xlsx
          </button>
        </li>
      </ul>
    </div>
  );
}
```

- [ ] **Step 2: Create API route for xlsx generation**

Create `src/app/api/admin/bookkeeping/export/route.ts` — uses exceljs to build the workbook server-side and streams the response.

- [ ] **Step 3: Wire export button into Active Year and Archive detail pages**

Add `<ExportButton year={activeYear.year} />` to the header actions in both pages.

- [ ] **Step 4: Run build to verify**

Run: `pnpm run build`

- [ ] **Step 5: Commit**

```bash
git add src/app/(app)/(portal)/admin/bookkeeping/components/export-button.tsx \
       src/app/api/admin/bookkeeping/export/route.ts \
       src/app/(app)/(portal)/admin/bookkeeping/page.tsx \
       "src/app/(app)/(portal)/admin/bookkeeping/archive/[year]/page.tsx"
git commit -m "feat(bookkeeping): add xlsx export with ExportButton and API route"
```

---

## Chunk 5: Integration + Cleanup

### Task 15: Wire Close Year and Activate Year buttons

**Files:**
- Modify: `src/app/(app)/(portal)/admin/bookkeeping/page.tsx` — Add Close Year button
- Modify: `src/app/(app)/(portal)/admin/bookkeeping/setup/page.tsx` — Add Activate Year button

- [ ] **Step 1: Add Close Year confirmation dialog to Active Year page**

Use a `<dialog>` element (DaisyUI modal pattern) with confirmation text. On confirm, call `closeYear(activeYear.year)`.

- [ ] **Step 2: Add Activate Year button to Setup page**

Button calls `activateYear(planningYear.year)`. Validates fee tiers exist before showing the button (query fee tier count for the year).

- [ ] **Step 3: Run build to verify**
- [ ] **Step 4: Commit**

```bash
git add src/app/(app)/(portal)/admin/bookkeeping/page.tsx \
       src/app/(app)/(portal)/admin/bookkeeping/setup/page.tsx
git commit -m "feat(bookkeeping): wire Close Year and Activate Year lifecycle buttons"
```

### Task 16: Update existing Settings/Years to link to Bookkeeping

**Files:**
- Modify: `src/app/(app)/(portal)/admin/settings/years/page.tsx`

- [ ] **Step 1: Add a banner or link to Bookkeeping**

The existing Camp Years settings page should note that year lifecycle management has moved to Bookkeeping. Add a link at the top: "Year lifecycle management (finalize, rollover, activate) is now in [Bookkeeping](/admin/bookkeeping)."

Keep the existing page functional — it still shows year cards and lessons learned. The `finalizeYear` and `beginNewYear` actions in `admin/settings/years/actions.ts` can remain as they are (the Bookkeeping actions are new, parallel implementations using the same contracts).

- [ ] **Step 2: Commit**

```bash
git add src/app/(app)/(portal)/admin/settings/years/page.tsx
git commit -m "feat(bookkeeping): add Bookkeeping link to Camp Years settings page"
```

### Task 17: Run full test suite and lint

- [ ] **Step 1: Run lint**

Run: `npx biome check`
Fix any issues: `npx biome check --write`

- [ ] **Step 2: Run tests**

Run: `pnpm test`

- [ ] **Step 3: Run build**

Run: `pnpm run build`

- [ ] **Step 4: Fix any failures and commit**

```bash
git add -A
git commit -m "chore: fix lint and type errors in bookkeeping implementation"
```
