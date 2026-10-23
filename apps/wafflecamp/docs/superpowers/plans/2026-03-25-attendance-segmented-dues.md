# Attendance-Segmented Dues & Engagement Funnel — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Segment dues stats by attendance status and add an engagement funnel page showing login/RSVP/payment progression.

**Architecture:** Update the `member_dues_status` DB view to include `attendance_response` and `has_logged_in` columns. Update dues page and dashboard to use confirmed-attending as the denominator. Create a new `/admin/reports/engagement` page with funnel visualization and segmented member tabs.

**Tech Stack:** Supabase (Postgres view migration), Next.js App Router (server + client components), DaisyUI (progress bars, tabs, cards)

---

### Task 1: Database Migration — Add attendance + login columns to view

**Files:**
- Create: `supabase/migrations/00211_add_attendance_to_dues_view.sql`

- [ ] **Step 1: Write the migration SQL**

```sql
-- Add attendance_response and has_logged_in to member_dues_status view
-- Enables segmentation of dues by attendance status and login engagement

CREATE OR REPLACE VIEW member_dues_status AS
SELECT
  p.id AS user_id, p.name, p.email,
  p.status AS member_status,
  EXTRACT(year FROM now())::integer AS year,
  -- Attendance from member_camp_years (NULL = no camp year row, treated as undecided)
  cy.attendance_response,
  -- Login status from auth.users
  (u.last_sign_in_at IS NOT NULL) AS has_logged_in,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues')
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
  ) AS has_paid_base_dues,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
  ) AS has_paid_rv_dues,
  (
    SELECT dp.dues_type::text
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
    LIMIT 1
  ) AS rv_type,
  COALESCE((
    SELECT sum(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
    AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues', 'rv_30amp', 'rv_50amp')
  ), 0) AS total_paid,
  COALESCE((
    SELECT sum(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
    AND dp.dues_type = 'donation'
  ), 0) AS total_donations,
  EXISTS (
    SELECT 1 FROM shelters s
    WHERE s.owner_user_id = p.id
    AND s.shelter_type IN ('rv', 'trailer')
    AND s.year = EXTRACT(year FROM now())::integer
  ) AS owns_rv_shelter,
  (
    SELECT s.rv_amperage
    FROM shelters s
    WHERE s.owner_user_id = p.id
    AND s.shelter_type IN ('rv', 'trailer')
    AND s.year = EXTRACT(year FROM now())::integer
    LIMIT 1
  ) AS rv_amperage
FROM profiles p
LEFT JOIN member_camp_years cy
  ON cy.user_id = p.id AND cy.year = EXTRACT(year FROM now())::integer
LEFT JOIN auth.users u
  ON u.id = p.id
WHERE p.status IN ('approved', 'active') OR p.role = 'admin'
ORDER BY p.name;
```

- [ ] **Step 2: Apply migration locally**

Run: `supabase db push --local`
Expected: Migration 00211 applied successfully.

- [ ] **Step 3: Verify the view returns new columns**

Run against local Supabase:
```sql
SELECT user_id, name, attendance_response, has_logged_in, has_paid_base_dues
FROM member_dues_status
LIMIT 5;
```
Expected: Rows with `attendance_response` (text or NULL) and `has_logged_in` (boolean).

- [ ] **Step 4: Regenerate types**

Run: `pnpm db:types && pnpm db:pull`
Apply post-pull fixes per CLAUDE.md (tsvector, empty defaults, auth stub).

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/00211_add_attendance_to_dues_view.sql
git commit -m "feat: add attendance_response and has_logged_in to member_dues_status view"
```

---

### Task 2: Dues Page — Attendance-segmented stat cards

**Files:**
- Modify: `src/app/(portal)/admin/dues/page.tsx`

- [ ] **Step 1: Update DuesMember interface to include new columns**

In `src/app/(portal)/admin/dues/page.tsx`, add to the `DuesMember` interface:

```typescript
interface DuesMember {
  user_id: string | null;
  name: string | null;
  email: string | null;
  member_status: string | null;
  has_paid_base_dues: boolean | null;
  has_paid_rv_dues: boolean | null;
  rv_type: string | null;
  total_paid: number | null;
  total_donations: number | null;
  year: number | null;
  owns_rv_shelter: boolean | null;
  rv_amperage: number | null;
  attendance_response: string | null;  // NEW
  has_logged_in: boolean | null;       // NEW
}
```

- [ ] **Step 2: Compute attendance-segmented stats**

After `const totalMembers = members.length;`, add:

```typescript
const confirmedAttending = members.filter((m) => m.attendance_response === "attending").length;
const paidAttending = members.filter((m) => m.attendance_response === "attending" && m.has_paid_base_dues).length;
const undecidedCount = members.filter(
  (m) => m.attendance_response === "undecided" || m.attendance_response === null,
).length;
const notAttendingCount = members.filter((m) => m.attendance_response === "not_attending").length;
```

- [ ] **Step 3: Update the Base Dues stat card**

Replace the Base Dues card (lines 97-106) with:

```tsx
<div className="card bg-base-100 shadow">
  <div className="card-body p-4">
    <p className="text-base-content/60 text-sm">Base Dues</p>
    <p className="font-bold text-2xl">
      {paidAttending}/{confirmedAttending}
    </p>
    <p className="text-base-content/60 text-xs">
      {confirmedAttending > 0 ? `$${(baseDuesStats?.total_collected || 0).toLocaleString()} collected` : "No confirmed attendees"}
    </p>
    {(undecidedCount > 0 || notAttendingCount > 0) && (
      <p className="text-base-content/40 text-xs">
        {undecidedCount > 0 && `${undecidedCount} undecided`}
        {undecidedCount > 0 && notAttendingCount > 0 && " · "}
        {notAttendingCount > 0 && `${notAttendingCount} not attending`}
      </p>
    )}
  </div>
</div>
```

- [ ] **Step 4: Pass attendance_response to normalizedMembers**

Add to the normalizedMembers map:

```typescript
attendance_response: m.attendance_response ?? null,
```

- [ ] **Step 5: Verify build**

Run: `pnpm run build`
Expected: Build succeeds.

- [ ] **Step 6: Commit**

```bash
git add src/app/(portal)/admin/dues/page.tsx
git commit -m "feat: attendance-segmented Base Dues stat card on dues page"
```

---

### Task 3: Dues Tabs — Attendance filter on Unpaid tab

**Files:**
- Modify: `src/app/(portal)/admin/dues/dues-tabs.tsx`

- [ ] **Step 1: Add attendance_response to DuesMember interface**

In `dues-tabs.tsx`, add to the `DuesMember` interface:

```typescript
attendance_response: string | null;  // NEW
```

- [ ] **Step 2: Add attendance filter state**

After `const [search, setSearch] = useState("");`, add:

```typescript
const [attendingOnly, setAttendingOnly] = useState(true);
```

- [ ] **Step 3: Filter unpaidBase by attendance when attendingOnly is true**

Replace the existing `unpaidBase` useMemo:

```typescript
const unpaidBase = useMemo(() => {
  const unpaid = members.filter((m) => !m.has_paid_base_dues);
  return attendingOnly ? unpaid.filter((m) => m.attendance_response === "attending") : unpaid;
}, [members, attendingOnly]);
```

- [ ] **Step 4: Add the toggle UI above the tabs**

Inside the card-body that contains the tabs, add a toggle before the search input. Replace the existing `<div className="pb-3">` search container:

```tsx
<div className="flex items-center gap-3 pb-3">
  {activeTab === "unpaid" && (
    <label className="flex cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        className="toggle toggle-sm toggle-primary"
        checked={attendingOnly}
        onChange={(e) => setAttendingOnly(e.target.checked)}
      />
      <span className="text-base-content/60 text-xs">Attending only</span>
    </label>
  )}
  <input
    type="text"
    placeholder="Search name or email..."
    value={search}
    onChange={(e) => setSearch(e.target.value)}
    className="input input-bordered input-sm w-full bg-base-200 sm:w-48"
  />
</div>
```

- [ ] **Step 5: Verify build and lint**

Run: `npx biome check --write --unsafe src/app/(portal)/admin/dues/dues-tabs.tsx && pnpm run build`
Expected: No errors.

- [ ] **Step 6: Commit**

```bash
git add src/app/(portal)/admin/dues/dues-tabs.tsx
git commit -m "feat: attendance filter toggle on dues Unpaid tab"
```

---

### Task 4: Dashboard — Update stats and add engagement alert

**Files:**
- Modify: `src/components/dashboard/admin-stats.tsx`
- Modify: `src/app/(portal)/admin/dashboard/page.tsx`

- [ ] **Step 1: Update AdminStats interface and rendering**

In `src/components/dashboard/admin-stats.tsx`, update the stats interface:

```typescript
interface AdminStatsProps {
  stats: {
    totalHeadcount: number;
    memberCount: number;
    adminCount: number;
    pendingApplications: number;
    totalCollected: number;
    unpaidMembers: number;
    unpaidAttending: number;       // NEW
    confirmedAttending: number;    // NEW
    documentCompletion: number;
    upcomingShifts: number;
  };
}
```

Update the "Collected" card subtitle (line 39) from:

```tsx
<p className="text-base-content/60 text-xs">{stats.unpaidMembers} unpaid</p>
```

to:

```tsx
<p className="text-base-content/60 text-xs">
  {stats.unpaidAttending} unpaid of {stats.confirmedAttending} attending
</p>
```

- [ ] **Step 2: Add attendance + login queries to dashboard**

In `src/app/(portal)/admin/dashboard/page.tsx`, add two new queries to the existing `Promise.all` array (after the shift_gap_members query):

```typescript
// Attendance-segmented unpaid count
supabase
  .from("member_dues_status")
  .select("*", { count: "exact", head: true })
  .eq("has_paid_base_dues", false)
  .eq("attendance_response", "attending"),
// Confirmed attending count
supabase
  .from("member_dues_status")
  .select("*", { count: "exact", head: true })
  .eq("attendance_response", "attending"),
// Never logged in count
supabase
  .from("member_dues_status")
  .select("*", { count: "exact", head: true })
  .eq("has_logged_in", false),
```

Destructure the new results (add to the existing destructuring):

```typescript
{ count: unpaidAttendingCount },
{ count: confirmedAttendingCount },
{ count: neverLoggedInCount },
```

- [ ] **Step 3: Pass new stats to AdminStats**

Update the `stats` object:

```typescript
const stats = {
  totalHeadcount,
  memberCount: memberCount || 0,
  adminCount: adminCount || 0,
  pendingApplications: pendingApplications || 0,
  totalCollected,
  unpaidMembers: unpaidCount || 0,
  unpaidAttending: unpaidAttendingCount || 0,
  confirmedAttending: confirmedAttendingCount || 0,
  documentCompletion,
  upcomingShifts: upcomingShifts || 0,
};
```

- [ ] **Step 4: Update the unpaid alert card to use attending count**

Change the existing unpaid alert card condition and text from:

```tsx
{(unpaidCount || 0) > 0 && (
```

to:

```tsx
{(unpaidAttendingCount || 0) > 0 && (
```

And update the text from `{unpaidCount} unpaid member{...}` to:

```tsx
<p className="font-semibold">
  {unpaidAttendingCount} attending, unpaid
</p>
```

- [ ] **Step 5: Add the engagement alert card**

After the existing alert cards (shift gap card), add:

```tsx
{(neverLoggedInCount || 0) > 0 && (
  <Link
    href="/admin/reports/engagement"
    className="card bg-base-100 shadow transition-shadow hover:shadow-md"
  >
    <div className="card-body flex-row items-center gap-3 p-4">
      <div className="rounded-lg bg-warning/10 p-2">
        <Users className="h-5 w-5 text-warning" />
      </div>
      <div>
        <p className="font-semibold">
          {neverLoggedInCount} never logged in
        </p>
        <p className="text-base-content/60 text-sm">View engagement funnel &rarr;</p>
      </div>
    </div>
  </Link>
)}
```

- [ ] **Step 6: Verify build**

Run: `pnpm run build`
Expected: Build succeeds.

- [ ] **Step 7: Commit**

```bash
git add src/components/dashboard/admin-stats.tsx src/app/(portal)/admin/dashboard/page.tsx
git commit -m "feat: attendance-segmented dashboard stats and engagement alert card"
```

---

### Task 5: Engagement Funnel Page — Server component + funnel visualization

**Files:**
- Create: `src/app/(portal)/admin/reports/engagement/page.tsx`
- Create: `src/app/(portal)/admin/reports/engagement/engagement-funnel.tsx`
- Create: `src/app/(portal)/admin/reports/engagement/loading.tsx`

- [ ] **Step 1: Create the server component page**

Create `src/app/(portal)/admin/reports/engagement/page.tsx`:

```tsx
import Link from "next/link";

import { ArrowLeft } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";

import { EngagementFunnel } from "./engagement-funnel";
import { EngagementTabs } from "./engagement-tabs";

interface EngagementMember {
  user_id: string | null;
  name: string | null;
  email: string | null;
  member_status: string | null;
  attendance_response: string | null;
  has_logged_in: boolean | null;
  has_paid_base_dues: boolean | null;
}

export default async function EngagementPage() {
  const supabase = (await createClient()) as unknown as {
    from: (table: string) => {
      select: (columns: string) => {
        order: (column: string) => Promise<{ data: EngagementMember[] | null }>;
      };
    };
  };

  const { data: memberData } = await supabase
    .from("member_dues_status")
    .select("user_id, name, email, member_status, attendance_response, has_logged_in, has_paid_base_dues")
    .order("name");

  const members = (memberData as EngagementMember[]) || [];

  const total = members.length;
  const loggedIn = members.filter((m) => m.has_logged_in).length;
  const attending = members.filter((m) => m.attendance_response === "attending").length;
  const paidDues = members.filter((m) => m.has_paid_base_dues).length;

  const normalizedMembers = members.map((m) => ({
    user_id: m.user_id ?? "",
    name: m.name ?? "Unknown",
    email: m.email ?? null,
    member_status: m.member_status ?? "pending",
    attendance_response: m.attendance_response,
    has_logged_in: m.has_logged_in ?? false,
    has_paid_base_dues: m.has_paid_base_dues ?? false,
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/reports" className="btn btn-ghost btn-sm shrink-0">
          <ArrowLeft className="h-4 w-4" />
          Back
        </Link>
        <PageHeader title="Member Engagement" subtitle="Login, RSVP, and payment progression" />
      </div>

      <EngagementFunnel total={total} loggedIn={loggedIn} attending={attending} paidDues={paidDues} />

      <EngagementTabs members={normalizedMembers} />
    </div>
  );
}
```

- [ ] **Step 2: Create the funnel visualization component**

Create `src/app/(portal)/admin/reports/engagement/engagement-funnel.tsx`:

```tsx
"use client";

interface EngagementFunnelProps {
  total: number;
  loggedIn: number;
  attending: number;
  paidDues: number;
}

const stages = [
  { key: "total", label: "Total Members", color: "progress-primary" },
  { key: "loggedIn", label: "Logged In", color: "progress-info" },
  { key: "attending", label: "Confirmed Attending", color: "progress-secondary" },
  { key: "paidDues", label: "Paid Dues", color: "progress-success" },
] as const;

export function EngagementFunnel({ total, loggedIn, attending, paidDues }: EngagementFunnelProps) {
  const counts: Record<string, number> = { total, loggedIn, attending, paidDues };

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="font-semibold text-lg">Engagement Funnel</h2>
      </div>
      <div className="card-body space-y-4">
        {stages.map((stage) => {
          const count = counts[stage.key];
          const pct = total > 0 ? Math.round((count / total) * 100) : 0;
          return (
            <div key={stage.key}>
              <div className="mb-1 flex items-baseline justify-between">
                <span className="font-medium text-sm">{stage.label}</span>
                <span className="text-base-content/60 text-sm">
                  {count} <span className="text-xs">({pct}%)</span>
                </span>
              </div>
              <progress className={`progress ${stage.color} w-full`} value={count} max={total} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Create the loading skeleton**

Create `src/app/(portal)/admin/reports/engagement/loading.tsx`:

```tsx
import { PageSkeleton } from "@/components/skeletons";

export default function EngagementLoading() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <div className="skeleton h-8 w-16 rounded" />
        <div className="space-y-2">
          <div className="skeleton h-8 w-48 rounded" />
          <div className="skeleton h-4 w-64 rounded" />
        </div>
      </div>
      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <div className="skeleton h-5 w-40 rounded" />
        </div>
        <div className="card-body space-y-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={`bar-${i}`}>
              <div className="mb-1 flex justify-between">
                <div className="skeleton h-4 w-32 rounded" />
                <div className="skeleton h-4 w-16 rounded" />
              </div>
              <div className="skeleton h-4 w-full rounded" />
            </div>
          ))}
        </div>
      </div>
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="skeleton h-64 w-full rounded" />
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Verify build**

Run: `pnpm run build`
Expected: Build succeeds (EngagementTabs not yet created — will show import error).

- [ ] **Step 5: Commit**

```bash
git add src/app/(portal)/admin/reports/engagement/
git commit -m "feat: engagement funnel page with server component and funnel visualization"
```

---

### Task 6: Engagement Tabs — Segmented member list

**Files:**
- Create: `src/app/(portal)/admin/reports/engagement/engagement-tabs.tsx`

- [ ] **Step 1: Create the engagement tabs component**

Create `src/app/(portal)/admin/reports/engagement/engagement-tabs.tsx`:

```tsx
"use client";

import { useMemo, useState } from "react";

import Link from "next/link";

import { ExternalLink } from "lucide-react";

interface EngagementMember {
  user_id: string;
  name: string;
  email: string | null;
  member_status: string;
  attendance_response: string | null;
  has_logged_in: boolean;
  has_paid_base_dues: boolean;
}

interface EngagementTabsProps {
  members: EngagementMember[];
}

type Tab = "never_logged_in" | "no_rsvp" | "undecided" | "not_attending";

function filterBySearch(members: EngagementMember[], search: string): EngagementMember[] {
  if (!search) return members;
  const q = search.toLowerCase();
  return members.filter((m) => m.name.toLowerCase().includes(q) || (m.email ?? "").toLowerCase().includes(q));
}

export function EngagementTabs({ members }: EngagementTabsProps) {
  const [activeTab, setActiveTab] = useState<Tab>("never_logged_in");
  const [search, setSearch] = useState("");

  const neverLoggedIn = useMemo(() => members.filter((m) => !m.has_logged_in), [members]);
  const noRsvp = useMemo(
    () => members.filter((m) => m.has_logged_in && m.attendance_response === null),
    [members],
  );
  const undecided = useMemo(
    () => members.filter((m) => m.attendance_response === "undecided"),
    [members],
  );
  const notAttending = useMemo(
    () => members.filter((m) => m.attendance_response === "not_attending"),
    [members],
  );

  const filtered = useMemo(() => {
    const source =
      activeTab === "never_logged_in"
        ? neverLoggedIn
        : activeTab === "no_rsvp"
          ? noRsvp
          : activeTab === "undecided"
            ? undecided
            : notAttending;
    return filterBySearch(source, search);
  }, [activeTab, neverLoggedIn, noRsvp, undecided, notAttending, search]);

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "never_logged_in", label: "Never Logged In", count: neverLoggedIn.length },
    { key: "no_rsvp", label: "No RSVP", count: noRsvp.length },
    { key: "undecided", label: "Undecided", count: undecided.length },
    { key: "not_attending", label: "Not Attending", count: notAttending.length },
  ];

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b pb-0">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div role="tablist" className="tabs tabs-bordered">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                aria-controls={`tabpanel-${tab.key}`}
                className={`tab gap-1.5 ${activeTab === tab.key ? "tab-active" : ""}`}
                onClick={() => {
                  setActiveTab(tab.key);
                  setSearch("");
                }}
              >
                {tab.label}
                <span className="badge badge-sm">{tab.count}</span>
              </button>
            ))}
          </div>
          <div className="pb-3">
            <input
              type="text"
              placeholder="Search name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input input-bordered input-sm w-full bg-base-200 sm:w-48"
            />
          </div>
        </div>
      </div>

      <div className="card-body" role="tabpanel" id={`tabpanel-${activeTab}`}>
        {filtered.length === 0 ? (
          <p className="py-4 text-center text-base-content/60">
            {search ? "No members match your search." : "No members in this category."}
          </p>
        ) : (
          <div className="max-h-96 overflow-auto">
            <table className="table-sm table">
              <thead className="sticky top-0 bg-base-100">
                <tr>
                  <th>Name</th>
                  <th className="hidden sm:table-cell">Email</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((m) => (
                  <tr key={m.user_id}>
                    <td>
                      <div className="font-medium">{m.name}</div>
                      {m.email && <div className="text-base-content/50 text-xs sm:hidden">{m.email}</div>}
                    </td>
                    <td className="hidden sm:table-cell">
                      {m.email ? (
                        <span className="text-sm">{m.email}</span>
                      ) : (
                        <span className="text-base-content/40 text-sm italic">No email</span>
                      )}
                    </td>
                    <td>
                      <span className="badge badge-ghost badge-sm">{m.member_status}</span>
                    </td>
                    <td>
                      {m.email && (
                        <Link
                          href={`/admin/members?search=${encodeURIComponent(m.email)}`}
                          className="btn btn-ghost btn-xs"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify full build**

Run: `npx biome check --write --unsafe src/app/(portal)/admin/reports/engagement/ && pnpm run build`
Expected: Build succeeds, no lint errors.

- [ ] **Step 3: Commit**

```bash
git add src/app/(portal)/admin/reports/engagement/engagement-tabs.tsx
git commit -m "feat: engagement tabs with searchable segmented member lists"
```

---

### Task 7: Reports Page — Add engagement link

**Files:**
- Modify: `src/app/(portal)/admin/reports/page.tsx`

- [ ] **Step 1: Add engagement report to the reports list**

In `src/app/(portal)/admin/reports/page.tsx`, add to the `reports` array after the existing entries:

```typescript
{
  title: "Member Engagement",
  description: "Login rates, RSVP status, and payment funnel for all members",
  href: "/admin/reports/engagement",
  icon: Users,
  color: "text-warning",
},
```

The `Users` icon is already imported.

- [ ] **Step 2: Verify build**

Run: `pnpm run build`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/app/(portal)/admin/reports/page.tsx
git commit -m "feat: add engagement funnel to reports page navigation"
```

---

### Task 8: Final verification and PR

- [ ] **Step 1: Run full lint**

Run: `npx biome check src/app/(portal)/admin/dues/ src/app/(portal)/admin/dashboard/ src/app/(portal)/admin/reports/ src/components/dashboard/`
Expected: No errors.

- [ ] **Step 2: Run full build**

Run: `pnpm run build`
Expected: Build succeeds.

- [ ] **Step 3: Run tests**

Run: `pnpm test`
Expected: All tests pass (no existing tests directly test these views/pages).

- [ ] **Step 4: Create PR**

Branch name: `feat/attendance-segmented-dues`

PR title: `feat: attendance-segmented dues stats and engagement funnel`

PR body should reference the spec (`docs/superpowers/specs/2026-03-25-attendance-segmented-dues-design.md`) and list test plan:
- Dues page: Base Dues card shows `paid/confirmedAttending` with undecided/not-attending subtitle
- Dues Unpaid tab: defaults to attending-only, toggle widens to all
- Dashboard: "Collected" card shows unpaid-of-attending, new "never logged in" alert card
- Engagement funnel: 4-stage progress bars with correct counts
- Engagement tabs: 4 tabs with searchable member lists, responsive columns
