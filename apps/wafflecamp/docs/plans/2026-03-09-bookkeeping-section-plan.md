# Bookkeeping Section Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the "Camp Years" settings page with a dedicated "Bookkeeping" nav section containing three pages: Active Year, Year Archive, and Exports.

**Architecture:** Pure file moves and new page creation — no DB changes. The `camp_years` table, status machine, and `rollover_year` RPC are untouched. We rename two cache invalidators, add a Bookkeeping accordion to the admin nav, create the three new route directories, and redirect the old paths.

**Tech Stack:** Next.js 14 App Router, Supabase, DaisyUI, Vitest, Playwright, Biome

---

### Task 1: Rename cache invalidators

**Files:**
- Modify: `src/lib/cache/invalidate.ts`
- Modify: `src/lib/cache/invalidate.test.ts`

**Step 1: Update `invalidate.ts`**

Replace the `settingsYears` entry with two new entries:

```ts
// Replace this line:
settingsYears: () => revalidatePath("/admin/settings/years"),

// With these two:
bookkeepingActiveYear: () => revalidatePath("/admin/bookkeeping/active-year"),
bookkeepingArchive: () => revalidatePath("/admin/bookkeeping/archive", "layout"),
```

**Step 2: Update `invalidate.test.ts`**

Find the `settingsYears` test block (around line 250) and replace it with:

```ts
it("bookkeepingActiveYear invalidates /admin/bookkeeping/active-year", () => {
  invalidate.bookkeepingActiveYear();
  expect(revalidatePath).toHaveBeenCalledWith("/admin/bookkeeping/active-year");
  expect(revalidatePath).toHaveBeenCalledTimes(1);
});

it("bookkeepingArchive invalidates /admin/bookkeeping/archive layout", () => {
  invalidate.bookkeepingArchive();
  expect(revalidatePath).toHaveBeenCalledWith("/admin/bookkeeping/archive", "layout");
  expect(revalidatePath).toHaveBeenCalledTimes(1);
});
```

**Step 3: Run tests**

```bash
pnpm test src/lib/cache/invalidate.test.ts
```

Expected: all tests pass.

**Step 4: Commit**

```bash
git add src/lib/cache/invalidate.ts src/lib/cache/invalidate.test.ts
git commit -m "refactor(cache): rename settingsYears → bookkeepingActiveYear + bookkeepingArchive"
```

---

### Task 2: Add Bookkeeping nav section

**Files:**
- Modify: `src/components/admin-nav.tsx`

**Step 1: Add icons to the import**

Add `Archive, BookOpen, Download` to the lucide-react import list (keep alphabetical order):

```ts
import {
  Archive,
  BarChart3,
  Bell,
  Bike,
  BookOpen,
  Building2,
  Calendar,
  CalendarDays,
  Car,
  CheckSquare,
  ChefHat,
  ClipboardList,
  CreditCard,
  Download,
  FileText,
  GraduationCap,
  Home,
  LayoutDashboard,
  LogIn,
  Mail,
  MessageCircle,
  Package,
  Palette,
  PiggyBank,
  Receipt,
  Settings,
  Shirt,
  Tag,
  Ticket,
  Trophy,
  Truck,
  UserCog,
  Users,
  UtensilsCrossed,
} from "lucide-react";
```

**Step 2: Add Bookkeeping section to `navSections`**

Insert after the `Reports` section and before the `Content` section:

```ts
{
  title: "Bookkeeping",
  items: [
    { href: "/admin/bookkeeping/active-year", label: "Active Year", icon: BookOpen },
    { href: "/admin/bookkeeping/archive", label: "Year Archive", icon: Archive },
    { href: "/admin/bookkeeping/exports", label: "Exports", icon: Download },
  ],
},
```

**Step 3: Remove "Camp Years" from `settingsItems`**

```ts
// Remove this line:
{ href: "/admin/settings/years", label: "Camp Years" },
```

**Step 4: Run lint**

```bash
npx biome check src/components/admin-nav.tsx
```

Expected: no errors.

**Step 5: Commit**

```bash
git add src/components/admin-nav.tsx
git commit -m "feat(nav): add Bookkeeping section (Active Year, Year Archive, Exports), remove Camp Years from Settings"
```

---

### Task 3: Create Active Year page

**Files:**
- Create: `src/app/(portal)/admin/bookkeeping/active-year/actions.ts`
- Create: `src/app/(portal)/admin/bookkeeping/active-year/year-card.tsx`
- Create: `src/app/(portal)/admin/bookkeeping/active-year/page.tsx`

**Step 1: Create `actions.ts`**

```ts
"use server";

import { invalidate } from "@/lib/cache";
import { assertValidCampYearTransition, type CampYearStatus, requires } from "@/lib/contracts";
import { NotFoundError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrapMutation } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { createServiceClient } from "@/lib/supabase/server";

async function getYearStatus(supabase: ReturnType<typeof createServiceClient>, year: number) {
  const { data, error } = await supabase.from("camp_years").select("status").eq("year", year).single();
  if (error || !data) throw new NotFoundError(`Camp year ${year}`);
  return data.status;
}

export async function closeYear(year: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();
      const status = await getYearStatus(supabase, year);
      assertValidCampYearTransition(status as CampYearStatus, "finalized");
      unwrapMutation(
        await supabase
          .from("camp_years")
          .update({ status: "finalized", finalized_at: new Date().toISOString() })
          .eq("year", year),
      );
      invalidate.bookkeepingActiveYear();
      invalidate.bookkeepingArchive();
    },
    { action: "closeYear", extra: { year } },
  );
}

export async function startPlanningNextYear(currentYear: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();
      const status = await getYearStatus(supabase, currentYear);
      requires(
        (status as CampYearStatus) === "finalized",
        `Camp year ${currentYear} must be closed before planning the next year`,
      );
      type RpcFn = (fn: string, params: Record<string, number>) => Promise<{ error: { message: string } | null }>;
      const { error } = await (supabase.rpc as unknown as RpcFn)("rollover_year", {
        from_year: currentYear,
        to_year: currentYear + 1,
      });
      if (error) throw new Error(error.message);
      invalidate.bookkeepingActiveYear();
      invalidate.bookkeepingArchive();
    },
    { action: "startPlanningNextYear", extra: { currentYear } },
  );
}

export async function saveLessonsLearned(year: number, text: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();
      unwrapMutation(await supabase.from("camp_years").update({ lessons_learned: text }).eq("year", year));
      invalidate.bookkeepingActiveYear();
      invalidate.bookkeepingArchive();
    },
    { action: "saveLessonsLearned", extra: { year } },
  );
}
```

**Step 2: Create `year-card.tsx`**

```tsx
"use client";

import { useCallback, useRef, useState, useTransition } from "react";

import { closeYear, saveLessonsLearned, startPlanningNextYear } from "./actions";

interface YearData {
  year: number;
  status: string;
  started_at: string | null;
  finalized_at: string | null;
  rolled_from_year: number | null;
  lessons_learned: string | null;
  hasNextYear: boolean;
  stats: {
    members: number;
    vendors: number;
    inventory: number;
    discounts: number;
    dates: number;
  };
}

const STATUS_BADGE: Record<string, { className: string; label: string }> = {
  planning: { className: "badge-warning", label: "Upcoming" },
  active: { className: "badge-info", label: "Active" },
  finalized: { className: "badge-success", label: "Closed" },
};

function formatDate(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function YearCard({ year }: { year: YearData }) {
  const [isPending, startTransition] = useTransition();
  const [confirmAction, setConfirmAction] = useState<"close" | "start-planning" | null>(null);
  const [lessonsText, setLessonsText] = useState(year.lessons_learned ?? "");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(null);

  const badge = STATUS_BADGE[year.status] ?? { className: "badge-ghost", label: year.status };
  const canClose = year.status === "active" || year.status === "planning";
  const showStartPlanning = year.status === "finalized" && !year.hasNextYear;

  const handleClose = useCallback(() => {
    startTransition(async () => {
      const result = await closeYear(year.year);
      if (!result.success) alert(result.error);
      setConfirmAction(null);
    });
  }, [year.year]);

  const handleStartPlanning = useCallback(() => {
    startTransition(async () => {
      const result = await startPlanningNextYear(year.year);
      if (!result.success) alert(result.error);
      setConfirmAction(null);
    });
  }, [year.year]);

  const handleLessonsChange = useCallback(
    (text: string) => {
      setLessonsText(text);
      setSaveStatus("idle");
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(async () => {
        setSaveStatus("saving");
        const result = await saveLessonsLearned(year.year, text);
        setSaveStatus(result.success ? "saved" : "idle");
      }, 1000);
    },
    [year.year],
  );

  return (
    <section className="rounded-lg border border-base-300 bg-base-100 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h2 className="font-bold text-xl">{year.year}</h2>
          <span className={`badge ${badge.className}`}>{badge.label}</span>
        </div>
        {canClose && (
          <button type="button" className="btn btn-warning btn-sm" onClick={() => setConfirmAction("close")}>
            Close {year.year}
          </button>
        )}
      </div>

      {/* Timestamps */}
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-base-content/60 text-sm">
        {year.started_at && <span>Opened: {formatDate(year.started_at)}</span>}
        {year.finalized_at && <span>Closed: {formatDate(year.finalized_at)}</span>}
        {year.rolled_from_year && <span>Rolled from: {year.rolled_from_year}</span>}
      </div>

      {/* Stats */}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: "Members", value: year.stats.members },
          { label: "Vendors", value: year.stats.vendors },
          { label: "Inventory", value: year.stats.inventory },
          { label: "Discounts", value: year.stats.discounts },
          { label: "Dates", value: year.stats.dates },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-lg bg-base-200/50 px-3 py-2 text-center">
            <div className="font-semibold text-lg">{value}</div>
            <div className="text-base-content/60 text-xs">{label}</div>
          </div>
        ))}
      </div>

      {/* Lessons Learned — only for non-closed years */}
      {year.status !== "finalized" && (
        <div className="mt-4">
          <label className="mb-1 block font-medium text-base-content/70 text-sm" htmlFor={`lessons-${year.year}`}>
            Lessons Learned
            {saveStatus === "saving" && <span className="ml-2 text-xs opacity-50">Saving...</span>}
            {saveStatus === "saved" && <span className="ml-2 text-success text-xs">Saved</span>}
          </label>
          <textarea
            id={`lessons-${year.year}`}
            className="textarea textarea-bordered w-full bg-base-200"
            rows={3}
            placeholder="What went well? What would you change?"
            value={lessonsText}
            onChange={(e) => handleLessonsChange(e.target.value)}
          />
        </div>
      )}

      {/* Start Planning prompt — shown after closing, before next year exists */}
      {showStartPlanning && (
        <div className="mt-4 rounded-lg border border-primary/30 bg-primary/10 p-4">
          <p className="font-medium text-sm">Ready to start planning {year.year + 1}?</p>
          <p className="mt-1 text-base-content/60 text-sm">
            This creates a new planning year and clones vendors, inventory, discount codes, and important dates from{" "}
            {year.year}.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm mt-3"
            onClick={() => setConfirmAction("start-planning")}
          >
            Start Planning {year.year + 1}
          </button>
        </div>
      )}

      {/* Confirmation Dialog */}
      {confirmAction && (
        <dialog className="modal modal-open" aria-modal="true">
          <div className="modal-box">
            {confirmAction === "close" && (
              <>
                <h3 className="font-bold text-lg">Close {year.year}?</h3>
                <p className="mt-3 text-base-content/70 text-sm">When you close this year:</p>
                <ul className="mt-2 space-y-2 text-sm">
                  <li className="flex items-start gap-2">
                    <span className="mt-0.5 text-success">✓</span>
                    <span>Member attendance resets for the new year</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="mt-0.5 text-success">✓</span>
                    <span>
                      Vendors, inventory, discount codes, and important dates clone forward when you open {year.year + 1}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="mt-0.5 text-success">✓</span>
                    <span>This year's records move to the Archive and remain fully accessible</span>
                  </li>
                </ul>
              </>
            )}
            {confirmAction === "start-planning" && (
              <>
                <h3 className="font-bold text-lg">Start Planning {year.year + 1}?</h3>
                <p className="py-4 text-base-content/70">
                  This creates a new planning year and clones vendors, inventory, discount codes, and important dates
                  from {year.year}. Member attendance starts fresh.
                </p>
              </>
            )}
            <div className="modal-action">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={isPending}
                onClick={() => setConfirmAction(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`btn ${confirmAction === "close" ? "btn-warning" : "btn-primary"}`}
                disabled={isPending}
                onClick={confirmAction === "close" ? handleClose : handleStartPlanning}
              >
                {isPending && <span className="loading loading-spinner loading-sm" />}
                {confirmAction === "close" ? `Close ${year.year}` : `Start Planning ${year.year + 1}`}
              </button>
            </div>
          </div>
          <form method="dialog" className="modal-backdrop">
            <button type="button" onClick={() => setConfirmAction(null)}>
              close
            </button>
          </form>
        </dialog>
      )}
    </section>
  );
}
```

**Step 3: Create `page.tsx`**

```tsx
import { BookOpen } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

import { YearCard } from "./year-card";

export const metadata: Metadata = {
  title: "Active Year | Bookkeeping",
};

export default async function ActiveYearPage() {
  const user = await requireAuth();
  const supabase = createServiceClient();

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!profile || profile.role !== "admin") redirect("/member/dashboard");

  const { data: allYears } = await supabase.from("camp_years").select("*").order("year", { ascending: false });
  const yearList = allYears ?? [];
  const yearSet = new Set(yearList.map((y) => y.year));

  // Show active/planning years, plus recently-closed years awaiting next-year creation
  const relevantYears = yearList.filter((y) => y.status !== "finalized" || !yearSet.has(y.year + 1));

  const stats: Record<number, { members: number; vendors: number; inventory: number; discounts: number; dates: number }> =
    {};

  for (const yr of relevantYears.map((y) => y.year)) {
    const [m, v, i, d, dt] = await Promise.all([
      supabase.from("member_camp_years").select("id", { count: "exact", head: true }).eq("year", yr),
      supabase.from("vendors").select("id", { count: "exact", head: true }).eq("year", yr),
      supabase.from("inventory_items").select("id", { count: "exact", head: true }).eq("year", yr),
      supabase.from("discount_codes").select("id", { count: "exact", head: true }).eq("year", yr),
      supabase.from("important_dates").select("id", { count: "exact", head: true }).eq("year", yr),
    ]);
    stats[yr] = {
      members: m.count ?? 0,
      vendors: v.count ?? 0,
      inventory: i.count ?? 0,
      discounts: d.count ?? 0,
      dates: dt.count ?? 0,
    };
  }

  const yearsWithContext = relevantYears.map((y) => ({
    ...y,
    hasNextYear: yearSet.has(y.year + 1),
    stats: stats[y.year] ?? { members: 0, vendors: 0, inventory: 0, discounts: 0, dates: 0 },
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <BookOpen className="h-6 w-6 text-primary" />
          Active Year
        </h1>
        <p className="mt-1 text-base-content/70">Open, close, and roll over the current camp year.</p>
      </div>

      {yearsWithContext.length === 0 ? (
        <div className="rounded-lg border border-base-300 bg-base-100 p-8 text-center text-base-content/50">
          No active year found. Contact a developer to seed initial data.
        </div>
      ) : (
        <div className="space-y-6">
          {yearsWithContext.map((year) => (
            <YearCard key={year.year} year={year} />
          ))}
        </div>
      )}
    </div>
  );
}
```

**Step 4: Run lint**

```bash
npx biome check "src/app/(portal)/admin/bookkeeping/active-year/"
```

Expected: no errors.

**Step 5: Commit**

```bash
git add "src/app/(portal)/admin/bookkeeping/active-year/"
git commit -m "feat: add Active Year page at /admin/bookkeeping/active-year"
```

---

### Task 4: Create Year Archive list page

**Files:**
- Create: `src/app/(portal)/admin/bookkeeping/archive/page.tsx`

**Step 1: Create `page.tsx`**

```tsx
import { Archive } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Year Archive | Bookkeeping",
};

const STATUS_BADGE: Record<string, { className: string; label: string }> = {
  planning: { className: "badge-warning", label: "Upcoming" },
  active: { className: "badge-info", label: "Active" },
  finalized: { className: "badge-success", label: "Closed" },
};

export default async function YearArchivePage() {
  const user = await requireAuth();
  const supabase = createServiceClient();

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!profile || profile.role !== "admin") redirect("/member/dashboard");

  const { data: years } = await supabase.from("camp_years").select("*").order("year", { ascending: false });
  const yearList = years ?? [];

  const memberCounts: Record<number, number> = {};
  for (const y of yearList) {
    const { count } = await supabase
      .from("member_camp_years")
      .select("id", { count: "exact", head: true })
      .eq("year", y.year);
    memberCounts[y.year] = count ?? 0;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Archive className="h-6 w-6 text-primary" />
          Year Archive
        </h1>
        <p className="mt-1 text-base-content/70">Browse records for any camp year.</p>
      </div>

      <div className="overflow-hidden rounded-lg border border-base-300">
        <table className="table w-full">
          <thead>
            <tr className="bg-base-200">
              <th>Year</th>
              <th>Status</th>
              <th>Members</th>
              <th>Opened</th>
              <th>Closed</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {yearList.map((y) => {
              const badge = STATUS_BADGE[y.status] ?? { className: "badge-ghost", label: y.status };
              return (
                <tr key={y.year} className="hover">
                  <td className="font-semibold">{y.year}</td>
                  <td>
                    <span className={`badge badge-sm ${badge.className}`}>{badge.label}</span>
                  </td>
                  <td>{memberCounts[y.year] ?? 0}</td>
                  <td className="text-base-content/60 text-sm">
                    {y.started_at ? new Date(y.started_at).toLocaleDateString() : "—"}
                  </td>
                  <td className="text-base-content/60 text-sm">
                    {y.finalized_at ? new Date(y.finalized_at).toLocaleDateString() : "—"}
                  </td>
                  <td>
                    <Link href={`/admin/bookkeeping/archive/${y.year}`} className="btn btn-ghost btn-xs">
                      View →
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {yearList.length === 0 && (
          <div className="p-8 text-center text-base-content/50">No camp years found.</div>
        )}
      </div>
    </div>
  );
}
```

**Step 2: Run lint**

```bash
npx biome check "src/app/(portal)/admin/bookkeeping/archive/page.tsx"
```

Expected: no errors.

**Step 3: Commit**

```bash
git add "src/app/(portal)/admin/bookkeeping/archive/"
git commit -m "feat: add Year Archive list page at /admin/bookkeeping/archive"
```

---

### Task 5: Create Year Archive detail page

**Files:**
- Create: `src/app/(portal)/admin/bookkeeping/archive/[year]/page.tsx`
- Create: `src/app/(portal)/admin/bookkeeping/archive/[year]/lessons-learned-field.tsx`

**Step 1: Create `lessons-learned-field.tsx`**

```tsx
"use client";

import { useCallback, useRef, useState } from "react";

import { saveLessonsLearned } from "../../active-year/actions";

interface LessonsLearnedFieldProps {
  year: number;
  initialText: string;
}

export function LessonsLearnedField({ year, initialText }: LessonsLearnedFieldProps) {
  const [text, setText] = useState(initialText);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(null);

  const handleChange = useCallback(
    (value: string) => {
      setText(value);
      setSaveStatus("idle");
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(async () => {
        setSaveStatus("saving");
        const result = await saveLessonsLearned(year, value);
        setSaveStatus(result.success ? "saved" : "idle");
      }, 1000);
    },
    [year],
  );

  return (
    <div className="mt-4">
      <div className="mb-1 flex items-center justify-between">
        <label className="font-medium text-base-content/70 text-sm" htmlFor={`lessons-${year}`}>
          Notes
        </label>
        {saveStatus === "saving" && <span className="text-base-content/40 text-xs">Saving...</span>}
        {saveStatus === "saved" && <span className="text-success text-xs">Saved</span>}
      </div>
      <textarea
        id={`lessons-${year}`}
        className="textarea textarea-bordered w-full bg-base-200"
        rows={5}
        placeholder="What went well? What would you change?"
        value={text}
        onChange={(e) => handleChange(e.target.value)}
      />
    </div>
  );
}
```

**Step 2: Create `page.tsx`**

```tsx
import { Archive } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

import { LessonsLearnedField } from "./lessons-learned-field";

interface Props {
  params: Promise<{ year: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { year } = await params;
  return { title: `${year} | Year Archive | Bookkeeping` };
}

const STATUS_BADGE: Record<string, { className: string; label: string }> = {
  planning: { className: "badge-warning", label: "Upcoming" },
  active: { className: "badge-info", label: "Active" },
  finalized: { className: "badge-success", label: "Closed" },
};

export default async function YearDetailPage({ params }: Props) {
  const { year: yearStr } = await params;
  const year = parseInt(yearStr, 10);
  if (isNaN(year)) notFound();

  const user = await requireAuth();
  const supabase = createServiceClient();

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!profile || profile.role !== "admin") redirect("/member/dashboard");

  const { data: campYear } = await supabase.from("camp_years").select("*").eq("year", year).single();
  if (!campYear) notFound();

  const [members, vendors, inventory, discounts, dates] = await Promise.all([
    supabase.from("member_camp_years").select("id", { count: "exact", head: true }).eq("year", year),
    supabase.from("vendors").select("id", { count: "exact", head: true }).eq("year", year),
    supabase.from("inventory_items").select("id", { count: "exact", head: true }).eq("year", year),
    supabase.from("discount_codes").select("id", { count: "exact", head: true }).eq("year", year),
    supabase.from("important_dates").select("id", { count: "exact", head: true }).eq("year", year),
  ]);

  const badge = STATUS_BADGE[campYear.status] ?? { className: "badge-ghost", label: campYear.status };

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/bookkeeping/archive" className="flex items-center gap-1 text-base-content/50 text-sm hover:text-base-content">
          <Archive className="h-3 w-3" />
          Year Archive
        </Link>
        <div className="mt-2 flex items-center gap-3">
          <h1 className="font-bold text-2xl">{year}</h1>
          <span className={`badge ${badge.className}`}>{badge.label}</span>
        </div>
        {campYear.status === "active" && (
          <Link href="/admin/bookkeeping/active-year" className="mt-1 text-primary text-sm hover:underline">
            Manage lifecycle →
          </Link>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        {[
          { label: "Members", value: members.count ?? 0 },
          { label: "Vendors", value: vendors.count ?? 0 },
          { label: "Inventory", value: inventory.count ?? 0 },
          { label: "Discounts", value: discounts.count ?? 0 },
          { label: "Dates", value: dates.count ?? 0 },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-lg border border-base-300 bg-base-100 px-4 py-3 text-center">
            <div className="font-bold text-2xl">{value}</div>
            <div className="text-base-content/60 text-xs">{label}</div>
          </div>
        ))}
      </div>

      {/* Lessons Learned */}
      <div className="rounded-lg border border-base-300 bg-base-100 p-6">
        <h2 className="font-semibold text-lg">Lessons Learned</h2>
        <p className="mt-1 text-base-content/60 text-sm">Notes captured for future planning.</p>
        <LessonsLearnedField year={year} initialText={campYear.lessons_learned ?? ""} />
      </div>

      {/* Post-Burn Surveys */}
      <div className="rounded-lg border border-base-300 bg-base-100 p-6">
        <h2 className="font-semibold text-lg">Post-Burn Surveys</h2>
        <p className="mt-1 text-base-content/60 text-sm">Survey responses collected after camp.</p>
        <p className="mt-4 text-base-content/40 text-sm italic">Coming soon</p>
      </div>

      {/* Reports */}
      <div className="rounded-lg border border-base-300 bg-base-100 p-6">
        <h2 className="font-semibold text-lg">Reports</h2>
        <p className="mt-1 text-base-content/60 text-sm">Year-end summaries and analysis.</p>
        <p className="mt-4 text-base-content/40 text-sm italic">Coming soon</p>
      </div>
    </div>
  );
}
```

**Step 3: Run lint**

```bash
npx biome check "src/app/(portal)/admin/bookkeeping/archive/[year]/"
```

Expected: no errors.

**Step 4: Commit**

```bash
git add "src/app/(portal)/admin/bookkeeping/archive/[year]/"
git commit -m "feat: add Year Archive detail page at /admin/bookkeeping/archive/[year]"
```

---

### Task 6: Move Exports to Bookkeeping

The existing `/admin/export` page and its supporting files move to `/admin/bookkeeping/exports/`. The old route becomes a redirect.

**Files:**
- Create: `src/app/(portal)/admin/bookkeeping/exports/actions.ts` (copy of `admin/export/actions.ts`)
- Create: `src/app/(portal)/admin/bookkeeping/exports/sheets-actions.ts` (copy of `admin/export/sheets-actions.ts`)
- Create: `src/app/(portal)/admin/bookkeeping/exports/export-buttons.tsx` (copy of `admin/export/export-buttons.tsx`)
- Create: `src/app/(portal)/admin/bookkeeping/exports/page.tsx` (copy of `admin/export/page.tsx`, updated metadata)
- Modify: `src/app/(portal)/admin/export/page.tsx` (replace with redirect)

**Step 1: Copy the four files**

Copy `actions.ts`, `sheets-actions.ts`, and `export-buttons.tsx` verbatim — the relative imports within those files (`./actions`, `./sheets-actions`) still resolve correctly after moving because they all live in the same directory.

For `page.tsx`, copy it and update only the metadata:

```ts
// Change:
export const metadata: Metadata = {
  title: "Ops Binder Export | Admin",
  description: "Generate fail-safe hard copies for offline playa use",
};

// To:
export const metadata: Metadata = {
  title: "Exports | Bookkeeping",
  description: "Export camp data and generate ops binder hard copies",
};
```

Everything else in `page.tsx` stays identical.

**Step 2: Replace `src/app/(portal)/admin/export/page.tsx` with a redirect**

```tsx
import { redirect } from "next/navigation";

export default function ExportRedirect() {
  redirect("/admin/bookkeeping/exports");
}
```

Leave `actions.ts`, `sheets-actions.ts`, and `export-buttons.tsx` in the old `/admin/export/` directory — the redirect page doesn't import them and they don't interfere.

**Step 3: Run lint**

```bash
npx biome check "src/app/(portal)/admin/bookkeeping/exports/"
```

Expected: no errors.

**Step 4: Commit**

```bash
git add "src/app/(portal)/admin/bookkeeping/exports/" "src/app/(portal)/admin/export/page.tsx"
git commit -m "feat: move Exports to /admin/bookkeeping/exports, redirect /admin/export"
```

---

### Task 7: Redirect old settings/years route and clean up

**Files:**
- Modify: `src/app/(portal)/admin/settings/years/page.tsx` (replace with redirect)
- Delete: `src/app/(portal)/admin/settings/years/actions.ts`
- Delete: `src/app/(portal)/admin/settings/years/year-cards.tsx`

**Step 1: Replace `page.tsx` with a redirect**

```tsx
import { redirect } from "next/navigation";

export default function YearsSettingsRedirect() {
  redirect("/admin/bookkeeping/active-year");
}
```

**Step 2: Delete the orphaned files**

```bash
rm "src/app/(portal)/admin/settings/years/actions.ts"
rm "src/app/(portal)/admin/settings/years/year-cards.tsx"
```

**Step 3: Run lint**

```bash
npx biome check "src/app/(portal)/admin/settings/years/page.tsx"
```

Expected: no errors.

**Step 4: Commit**

```bash
git add "src/app/(portal)/admin/settings/years/"
git commit -m "chore: redirect /admin/settings/years to /admin/bookkeeping/active-year, delete orphaned files"
```

---

### Task 8: Update E2E tests

**Files:**
- Modify: `e2e/workflows/medium-value.spec.ts`
- Modify: `e2e/smoke/admin-finance.spec.ts`

**Step 1: Update `medium-value.spec.ts`**

Find the "years settings page loads" test (around line 91) and update it:

```ts
// Change:
test("years settings page loads", async ({ page }) => {
  await page.goto("/admin/settings/years");

  const url = page.url();
  if (url.includes("/admin/settings/years")) {
    await expect(page.getByRole("main").getByRole("heading", { name: /camp years/i })).toBeVisible();
  } else {
    await expect(page.getByRole("main")).toBeVisible();
  }
});

// To:
test("active year page loads", async ({ page }) => {
  await page.goto("/admin/bookkeeping/active-year");

  await expect(page.getByRole("main").getByRole("heading", { name: /active year/i })).toBeVisible();
});
```

Also find the export reference (around line 221) and update the URL:

```ts
// Change:
await page.goto("/admin/export");

// To:
await page.goto("/admin/bookkeeping/exports");
```

**Step 2: Update `admin-finance.spec.ts`**

Find the export reference (around line 41) and update:

```ts
// Change:
await page.goto("/admin/export");

// To:
await page.goto("/admin/bookkeeping/exports");
```

**Step 3: Run lint**

```bash
npx biome check e2e/workflows/medium-value.spec.ts e2e/smoke/admin-finance.spec.ts
```

Expected: no errors.

**Step 4: Commit**

```bash
git add e2e/workflows/medium-value.spec.ts e2e/smoke/admin-finance.spec.ts
git commit -m "test(e2e): update URLs from settings/years and admin/export to bookkeeping routes"
```

---

### Task 9: Final check

**Step 1: Run full test suite**

```bash
pnpm test
```

Expected: all tests pass.

**Step 2: Run lint**

```bash
npx biome check
```

Expected: no errors.

**Step 3: Build check**

```bash
pnpm run build
```

Expected: build succeeds with no TypeScript errors.

**Step 4: Open PR**

```bash
git push -u origin HEAD
gh pr create \
  --title "feat: add Bookkeeping section (Active Year, Year Archive, Exports)" \
  --body "Replaces the confusing 'Camp Years' settings page with a dedicated Bookkeeping section.

## Changes
- New sidebar section: Bookkeeping (Active Year, Year Archive, Exports)
- Active Year page: lifecycle control with enhanced Close Year modal (checklist) and inline Start Planning prompt
- Year Archive: list of all years + drill-in detail per year (stats, lessons learned, placeholder sections for surveys/reports)
- Exports: moved from /admin/export to /admin/bookkeeping/exports
- Redirects: /admin/settings/years → /admin/bookkeeping/active-year, /admin/export → /admin/bookkeeping/exports
- Status labels: planning→Upcoming, active→Active, finalized→Closed
- Action labels: Finalize→Close Year, Begin→Start Planning
- No DB changes"
```
