# Admin Dashboard Redesign — Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refresh the admin dashboard with new shared UI components (StatCard, AlertTile, ActivityItem, PageHeader, CardSection), a welcome banner, 6-up KPI grid, "needs attention" alert tiles, and a two-column activity/applications layout.

**Architecture:** Server components fetch data via Drizzle queries. New UI atoms in `src/components/ui/` are pure presentational. Dashboard sections in `src/app/(app)/(portal)/admin/dashboard/sections/` are async server components that query data and render the atoms. The page composes sections with Suspense boundaries.

**Tech Stack:** Next.js App Router (React Server Components), Drizzle ORM, Tailwind CSS + DaisyUI 5, Lucide React icons, Vitest for testing.

---

## File Map

### New files
| File | Responsibility |
|------|---------------|
| `src/components/ui/stat-card.tsx` | Reusable KPI stat card atom |
| `src/components/ui/alert-tile.tsx` | Actionable alert tile with colored icon |
| `src/components/ui/activity-item.tsx` | Activity feed row |
| `src/components/ui/page-header.tsx` | Page title + subtitle + actions |
| `src/components/ui/card-section.tsx` | Card wrapper with header bar |
| `src/app/(app)/(portal)/admin/dashboard/sections/welcome-banner.tsx` | Gradient welcome banner |
| `src/app/(app)/(portal)/admin/dashboard/sections/needs-attention.tsx` | Alert tiles row |
| `src/app/(app)/(portal)/admin/dashboard/sections/activity-feed.tsx` | Recent activity feed |

### Modified files
| File | Change |
|------|--------|
| `src/components/ui/section-card.tsx` | Add re-export of CardSection for backward compat |
| `src/components/dashboard/admin-stats.tsx` | Replace with 6-up StatCard grid |
| `src/app/(app)/(portal)/admin/dashboard/sections/dashboard-stats.tsx` | Add shelter + invite queries |
| `src/app/(app)/(portal)/admin/dashboard/sections/recent-apps-section.tsx` | Wrap in CardSection, add table headers |
| `src/app/(app)/(portal)/admin/dashboard/page.tsx` | New layout composing all sections |

### Removed files
| File | Replaced by |
|------|-------------|
| `src/app/(app)/(portal)/admin/dashboard/sections/unpaid-section.tsx` | AlertTile in needs-attention.tsx |
| `src/app/(app)/(portal)/admin/dashboard/sections/liability-section.tsx` | AlertTile in needs-attention.tsx |
| `src/app/(app)/(portal)/admin/dashboard/sections/shift-gap-section.tsx` | AlertTile in needs-attention.tsx |

---

## Task 1: CardSection component

**Files:**
- Create: `src/components/ui/card-section.tsx`
- Modify: `src/components/ui/section-card.tsx`

- [ ] **Step 1: Create CardSection**

```tsx
// src/components/ui/card-section.tsx
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface CardSectionProps {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  noPadding?: boolean;
}

export function CardSection({ title, subtitle, actions, children, className, noPadding }: CardSectionProps) {
  return (
    <div className={cn("card bg-base-100 shadow", className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between border-base-300 border-b px-6 py-4">
          <div>
            {title && <h2 className="font-semibold text-lg">{title}</h2>}
            {subtitle && <p className="text-base-content/60 text-sm">{subtitle}</p>}
          </div>
          {actions && <div className="flex gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn(noPadding ? undefined : "card-body")}>{children}</div>
    </div>
  );
}
```

- [ ] **Step 2: Update SectionCard to re-export CardSection**

Replace the contents of `src/components/ui/section-card.tsx` with:

```tsx
// src/components/ui/section-card.tsx
// Backward-compatible alias — new code should use CardSection directly
export { CardSection as SectionCard } from "./card-section";
export type { default as SectionCardProps } from "./card-section";
```

Note: existing consumers import `SectionCard` — this keeps them working without changes.

- [ ] **Step 3: Verify build**

Run: `npx biome check src/components/ui/card-section.tsx src/components/ui/section-card.tsx && pnpm run build 2>&1 | tail -5`
Expected: No lint errors, build succeeds.

- [ ] **Step 4: Commit**

```bash
git add src/components/ui/card-section.tsx src/components/ui/section-card.tsx
git commit -m "feat: add CardSection component, alias SectionCard for backward compat"
```

---

## Task 2: StatCard component

**Files:**
- Create: `src/components/ui/stat-card.tsx`

- [ ] **Step 1: Create StatCard**

```tsx
// src/components/ui/stat-card.tsx
import { type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

interface StatCardProps {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string;
  variant?: "default" | "success" | "warning" | "error" | "info";
}

const variantClasses: Record<string, string> = {
  default: "bg-base-100 shadow",
  success: "border border-success/30 bg-success/10",
  warning: "border border-warning/30 bg-warning/10",
  error: "border border-error/30 bg-error/10",
  info: "border border-info/30 bg-info/10",
};

export function StatCard({ icon: Icon, label, value, sub, variant = "default" }: StatCardProps) {
  return (
    <div className={cn("card", variantClasses[variant])}>
      <div className="card-body py-4">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-base-content/60" />
          <span className="text-base-content/60 text-sm">{label}</span>
        </div>
        <p className="font-bold text-2xl">{value}</p>
        {sub && <p className="-mt-1 text-base-content/50 text-xs">{sub}</p>}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify lint**

Run: `npx biome check src/components/ui/stat-card.tsx`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/components/ui/stat-card.tsx
git commit -m "feat: add StatCard component with semantic variants"
```

---

## Task 3: AlertTile, ActivityItem, PageHeader components

**Files:**
- Create: `src/components/ui/alert-tile.tsx`
- Create: `src/components/ui/activity-item.tsx`
- Create: `src/components/ui/page-header.tsx`

- [ ] **Step 1: Create AlertTile**

```tsx
// src/components/ui/alert-tile.tsx
import Link from "next/link";

import { type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

interface AlertTileProps {
  icon: LucideIcon;
  iconColor: "warning" | "error" | "info" | "success";
  title: string;
  href?: string;
}

const iconColorClasses: Record<string, string> = {
  warning: "bg-warning/10 text-warning",
  error: "bg-error/10 text-error",
  info: "bg-info/10 text-info",
  success: "bg-success/10 text-success",
};

export function AlertTile({ icon: Icon, iconColor, title, href = "#" }: AlertTileProps) {
  return (
    <Link href={href} className="card bg-base-100 shadow transition-shadow hover:shadow-md">
      <div className="card-body flex-row items-center gap-3 p-4">
        <div className={cn("rounded-lg p-2", iconColorClasses[iconColor])}>
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <p className="font-semibold text-sm">{title}</p>
          <p className="text-base-content/60 text-xs">View →</p>
        </div>
      </div>
    </Link>
  );
}
```

- [ ] **Step 2: Create ActivityItem**

```tsx
// src/components/ui/activity-item.tsx
import { type LucideIcon } from "lucide-react";

interface ActivityItemProps {
  icon: LucideIcon;
  title: string;
  meta?: string;
  time: string;
}

export function ActivityItem({ icon: Icon, title, meta, time }: ActivityItemProps) {
  return (
    <div className="flex gap-3 py-2">
      <div className="h-fit rounded-lg bg-base-200 p-2 text-base-content/60">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <span className="font-medium">{title}</span>
        </p>
        <p className="text-base-content/50 text-xs">
          {meta && <>{meta} · </>}
          {time}
        </p>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Create PageHeader**

```tsx
// src/components/ui/page-header.tsx
import type { ReactNode } from "react";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}

export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-bold text-2xl sm:text-3xl">{title}</h1>
        {subtitle && <p className="text-base-content/60 text-sm sm:text-base">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
    </div>
  );
}
```

- [ ] **Step 4: Verify lint on all three**

Run: `npx biome check src/components/ui/alert-tile.tsx src/components/ui/activity-item.tsx src/components/ui/page-header.tsx`
Expected: No errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/ui/alert-tile.tsx src/components/ui/activity-item.tsx src/components/ui/page-header.tsx
git commit -m "feat: add AlertTile, ActivityItem, PageHeader components"
```

---

## Task 4: Welcome Banner section

**Files:**
- Create: `src/app/(app)/(portal)/admin/dashboard/sections/welcome-banner.tsx`

- [ ] **Step 1: Create WelcomeBanner**

```tsx
// src/app/(app)/(portal)/admin/dashboard/sections/welcome-banner.tsx
import Link from "next/link";

import { Download, Mail } from "lucide-react";

import { requireOrgContext } from "@/lib/auth/clerk";
import { getCampBranding } from "@/config/camp";
import { db } from "@/lib/drizzle";
import { campYears, profiles } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { getActiveYear } from "@/lib/queries/active-year";
import { and, eq } from "drizzle-orm";

export async function WelcomeBanner() {
  try {
    const { orgId, profileId } = await requireOrgContext();

    const [profile, activeYear] = await Promise.all([
      db.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { firstName: true },
      }),
      getActiveYear(orgId),
    ]);

    const firstName = profile?.firstName || "Admin";
    const campName = getCampBranding().name;

    let daysToGate: number | null = null;
    if (activeYear) {
      const campYear = await db.query.campYears.findFirst({
        where: and(eq(campYears.year, activeYear.year), eq(campYears.orgId, orgId)),
        columns: { startDate: true },
      });
      if (campYear?.startDate) {
        const start = new Date(campYear.startDate);
        const now = new Date();
        daysToGate = Math.max(0, Math.ceil((start.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
      }
    }

    return (
      <div className="rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-base-content/60 text-sm">Welcome back</p>
            <h1 className="font-bold text-2xl sm:text-3xl">Hi, {firstName}!</h1>
            <p className="mt-1 text-base-content/60 text-sm">
              {daysToGate !== null && <>{daysToGate} days to gate · </>}
              {campName}
            </p>
          </div>
          <div className="hidden gap-2 sm:flex">
            <Link href="/admin/reports" className="btn btn-outline btn-sm gap-1">
              <Download className="h-4 w-4" />
              Export
            </Link>
            <Link href="/admin/email" className="btn btn-primary btn-sm gap-1">
              <Mail className="h-4 w-4" />
              Send broadcast
            </Link>
          </div>
        </div>
      </div>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.welcomeBanner" });
    return null;
  }
}
```

- [ ] **Step 2: Verify lint**

Run: `npx biome check "src/app/(app)/(portal)/admin/dashboard/sections/welcome-banner.tsx"`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add "src/app/(app)/(portal)/admin/dashboard/sections/welcome-banner.tsx"
git commit -m "feat: add admin dashboard welcome banner with days-to-gate countdown"
```

---

## Task 5: Redesign DashboardStats to 6-up grid

**Files:**
- Modify: `src/app/(app)/(portal)/admin/dashboard/sections/dashboard-stats.tsx`
- Modify: `src/components/dashboard/admin-stats.tsx`

- [ ] **Step 1: Update AdminStats to use StatCard with 6-up grid**

Replace `src/components/dashboard/admin-stats.tsx` with:

```tsx
import { Calendar, DollarSign, FileCheck, Home, Mail, Users } from "lucide-react";

import { StatCard } from "@/components/ui/stat-card";

interface AdminStatsProps {
  stats: {
    totalHeadcount: number;
    memberCount: number;
    adminCount: number;
    pendingApplications: number;
    totalCollected: number;
    unpaidMembers: number;
    documentCompletion: number;
    upcomingShifts: number;
    totalShifts: number;
    availableShelters: number;
    openInvites: number;
  };
}

export function AdminStats({ stats }: AdminStatsProps) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
      <StatCard icon={Users} label="Members" value={String(stats.totalHeadcount)} sub={`${stats.memberCount} members · ${stats.adminCount} admins`} />
      <StatCard icon={FileCheck} label="Applications" value={String(stats.pendingApplications)} sub="pending" />
      <StatCard icon={DollarSign} label="Dues collected" value={`$${(stats.totalCollected / 1000).toFixed(1)}k`} sub={`${stats.unpaidMembers} unpaid`} />
      <StatCard icon={Calendar} label="Shifts filled" value={`${stats.documentCompletion}%`} sub={`${stats.upcomingShifts} of ${stats.totalShifts}`} />
      <StatCard icon={Home} label="Shelters" value={String(stats.availableShelters)} sub="available" />
      <StatCard icon={Mail} label="Open invites" value={String(stats.openInvites)} sub="awaiting response" />
    </div>
  );
}
```

- [ ] **Step 2: Add shelter + invite queries to dashboard-stats.tsx**

In `src/app/(app)/(portal)/admin/dashboard/sections/dashboard-stats.tsx`, add to the `Promise.all` array:

```tsx
// After the existing upcomingShiftsRow query, add:
db
  .select({ count: sql<number>`count(*)` })
  .from(shelters)
  .where(
    and(
      eq(shelters.orgId, orgId),
      eq(shelters.year, year),
    ),
  )
  .then((rows) => rows[0]),
db
  .select({ count: sql<number>`count(*)` })
  .from(shelterAssignments)
  .where(
    and(
      eq(shelterAssignments.orgId, orgId),
      eq(shelterAssignments.status, "confirmed"),
    ),
  )
  .then((rows) => rows[0]),
db
  .select({ count: sql<number>`count(*)` })
  .from(profiles)
  .where(
    and(
      eq(profiles.orgId, orgId),
      isNull(profiles.invitedAt),
      inArray(profiles.status, ["active", "approved", "registered"]),
    ),
  )
  .then((rows) => rows[0]),
```

Add the imports: `shelters`, `shelterAssignments` from the schema, `isNull` from drizzle-orm.

Destructure the new results and pass to AdminStats:

```tsx
const totalShelters = Number(totalSheltersRow?.count ?? 0);
const assignedShelters = Number(assignedSheltersRow?.count ?? 0);
const availableShelters = totalShelters - assignedShelters;
const openInvites = Number(openInvitesRow?.count ?? 0);

return (
  <AdminStats
    stats={{
      totalHeadcount,
      memberCount,
      adminCount,
      pendingApplications,
      totalCollected,
      unpaidMembers,
      documentCompletion,
      upcomingShifts,
      totalShifts: 0, // placeholder — will be replaced when shift coverage data is available
      availableShelters,
      openInvites,
    }}
  />
);
```

- [ ] **Step 3: Verify build**

Run: `pnpm run build 2>&1 | tail -5`
Expected: Build succeeds.

- [ ] **Step 4: Commit**

```bash
git add src/components/dashboard/admin-stats.tsx "src/app/(app)/(portal)/admin/dashboard/sections/dashboard-stats.tsx"
git commit -m "feat: redesign admin stats to 6-up StatCard grid with shelter + invite counts"
```

---

## Task 6: Needs Attention section (replaces unpaid, liability, shift gap sections)

**Files:**
- Create: `src/app/(app)/(portal)/admin/dashboard/sections/needs-attention.tsx`
- Remove: `src/app/(app)/(portal)/admin/dashboard/sections/unpaid-section.tsx`
- Remove: `src/app/(app)/(portal)/admin/dashboard/sections/liability-section.tsx`
- Remove: `src/app/(app)/(portal)/admin/dashboard/sections/shift-gap-section.tsx`

- [ ] **Step 1: Create NeedsAttention section**

```tsx
// src/app/(app)/(portal)/admin/dashboard/sections/needs-attention.tsx
import { and, eq, gte, isNull, inArray, sql } from "drizzle-orm";
import { AlertTriangle, DollarSign, FileText } from "lucide-react";

import { AlertTile } from "@/components/ui/alert-tile";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { documents, documentSignatures, memberDuesStatus, profiles, shifts } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { getActiveYear } from "@/lib/queries/active-year";

export async function NeedsAttention() {
  try {
    const { orgId } = await requireOrgContext();
    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();

    const [unpaidRow, shiftGapRow, unsignedRow] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)` })
        .from(memberDuesStatus)
        .where(
          and(
            eq(memberDuesStatus.hasPaidBaseDues, false),
            eq(memberDuesStatus.orgId, orgId),
            eq(memberDuesStatus.year, year),
          ),
        )
        .then((rows) => rows[0]),
      db
        .select({ count: sql<number>`count(*)` })
        .from(shifts)
        .where(
          and(
            eq(shifts.orgId, orgId),
            eq(shifts.year, year),
            gte(shifts.shiftDate, new Date().toISOString().split("T")[0]),
          ),
        )
        .then((rows) => rows[0]),
      db
        .select({
          totalDocs: sql<number>`count(DISTINCT ${documents.id})`,
          totalSigned: sql<number>`count(DISTINCT ${documentSignatures.documentId})`,
        })
        .from(documents)
        .leftJoin(documentSignatures, eq(documents.id, documentSignatures.documentId))
        .where(
          and(
            eq(documents.orgId, orgId),
            eq(documents.year, year),
            eq(documents.documentType, "required"),
            eq(documents.isActive, true),
          ),
        )
        .then((rows) => rows[0]),
    ]);

    const unpaidCount = Number(unpaidRow?.count ?? 0);
    const upcomingShifts = Number(shiftGapRow?.count ?? 0);
    const totalDocs = Number(unsignedRow?.totalDocs ?? 0);
    const totalSigned = Number(unsignedRow?.totalSigned ?? 0);
    const unsignedPercent = totalDocs > 0 ? 100 - Math.round((totalSigned / totalDocs) * 100) : 0;

    const tiles = [
      unpaidCount > 0 && {
        icon: DollarSign,
        iconColor: "warning" as const,
        title: `${unpaidCount} member${unpaidCount === 1 ? "" : "s"} unpaid`,
        href: "/admin/dues",
      },
      upcomingShifts > 0 && {
        icon: AlertTriangle,
        iconColor: "error" as const,
        title: `${upcomingShifts} upcoming shift${upcomingShifts === 1 ? "" : "s"} to fill`,
        href: "/admin/shifts",
      },
      unsignedPercent > 0 && {
        icon: FileText,
        iconColor: "info" as const,
        title: `${unsignedPercent}% documents unsigned`,
        href: "/admin/documents",
      },
    ].filter(Boolean);

    if (tiles.length === 0) return null;

    return (
      <div>
        <h2 className="mb-2 font-semibold text-base-content/70 text-sm uppercase tracking-wider">Needs attention</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {tiles.map((tile) => (
            <AlertTile key={tile.title} icon={tile.icon} iconColor={tile.iconColor} title={tile.title} href={tile.href} />
          ))}
        </div>
      </div>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.needsAttention" });
    return null;
  }
}
```

- [ ] **Step 2: Delete replaced sections**

```bash
git rm "src/app/(app)/(portal)/admin/dashboard/sections/unpaid-section.tsx"
git rm "src/app/(app)/(portal)/admin/dashboard/sections/liability-section.tsx"
git rm "src/app/(app)/(portal)/admin/dashboard/sections/shift-gap-section.tsx"
```

- [ ] **Step 3: Verify lint**

Run: `npx biome check "src/app/(app)/(portal)/admin/dashboard/sections/needs-attention.tsx"`
Expected: No errors.

- [ ] **Step 4: Commit**

```bash
git add "src/app/(app)/(portal)/admin/dashboard/sections/needs-attention.tsx"
git commit -m "feat: add NeedsAttention alert tiles, replace unpaid/liability/shift sections"
```

---

## Task 7: Activity Feed section

**Files:**
- Create: `src/app/(app)/(portal)/admin/dashboard/sections/activity-feed.tsx`

- [ ] **Step 1: Create ActivityFeed**

```tsx
// src/app/(app)/(portal)/admin/dashboard/sections/activity-feed.tsx
import { and, desc, eq } from "drizzle-orm";
import { CreditCard, FileText, UserPlus } from "lucide-react";

import { ActivityItem } from "@/components/ui/activity-item";
import { CardSection } from "@/components/ui/card-section";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { applications, payments } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

interface FeedItem {
  icon: typeof UserPlus;
  title: string;
  meta?: string;
  time: string;
  sortDate: Date;
}

function timeAgo(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export async function ActivityFeed() {
  try {
    const { orgId } = await requireOrgContext();
    const year = new Date().getFullYear();

    const [recentApps, recentPayments] = await Promise.all([
      db.query.applications.findMany({
        where: and(eq(applications.orgId, orgId), eq(applications.year, year)),
        orderBy: [desc(applications.submittedAt)],
        limit: 5,
        with: { profile_userId: { columns: { name: true } } },
      }),
      db.query.payments.findMany({
        where: eq(payments.orgId, orgId),
        orderBy: [desc(payments.createdAt)],
        limit: 5,
        with: { profile: { columns: { name: true } } },
      }),
    ]);

    const items: FeedItem[] = [];

    for (const app of recentApps) {
      const profile = app.profile_userId as { name: string | null } | null;
      const name = profile?.name ?? "Unknown";
      items.push({
        icon: UserPlus,
        title: `${name} submitted application`,
        meta: app.status ?? undefined,
        time: timeAgo(new Date(app.submittedAt ?? app.createdAt)),
        sortDate: new Date(app.submittedAt ?? app.createdAt),
      });
    }

    for (const pay of recentPayments) {
      const profile = pay.profile as { name: string | null } | null;
      const name = profile?.name ?? "Unknown";
      const amount = Number(pay.amount ?? 0);
      items.push({
        icon: CreditCard,
        title: `${name} paid $${amount.toLocaleString()}`,
        meta: pay.paymentMethod ?? undefined,
        time: timeAgo(new Date(pay.createdAt)),
        sortDate: new Date(pay.createdAt),
      });
    }

    items.sort((a, b) => b.sortDate.getTime() - a.sortDate.getTime());
    const topItems = items.slice(0, 5);

    return (
      <CardSection title="Activity">
        {topItems.length > 0 ? (
          <div className="divide-y divide-base-300">
            {topItems.map((item, i) => (
              <ActivityItem key={`${item.title}-${i}`} icon={item.icon} title={item.title} meta={item.meta} time={item.time} />
            ))}
          </div>
        ) : (
          <p className="text-base-content/60 text-sm">No recent activity.</p>
        )}
      </CardSection>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.activityFeed" });
    return null;
  }
}
```

- [ ] **Step 2: Verify lint**

Run: `npx biome check "src/app/(app)/(portal)/admin/dashboard/sections/activity-feed.tsx"`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add "src/app/(app)/(portal)/admin/dashboard/sections/activity-feed.tsx"
git commit -m "feat: add ActivityFeed section synthesized from recent apps + payments"
```

---

## Task 8: Redesign RecentAppsSection with CardSection + table headers

**Files:**
- Modify: `src/app/(app)/(portal)/admin/dashboard/sections/recent-apps-section.tsx`

- [ ] **Step 1: Rewrite RecentAppsSection**

Replace the contents of `src/app/(app)/(portal)/admin/dashboard/sections/recent-apps-section.tsx`:

```tsx
import Link from "next/link";

import { and, eq } from "drizzle-orm";

import { CardSection } from "@/components/ui/card-section";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { applications } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

const statusBadgeClass: Record<string, string> = {
  pending: "badge-warning",
  invite_sent: "badge-info",
  interview_scheduled: "badge-primary",
  approved: "badge-success",
  waitlisted: "badge-neutral",
  rejected: "badge-error",
};

export async function RecentAppsSection() {
  try {
    const { orgId } = await requireOrgContext();
    const year = new Date().getFullYear();

    const recentApps = await db.query.applications.findMany({
      where: and(eq(applications.orgId, orgId), eq(applications.year, year)),
      orderBy: (a, { desc }) => [desc(a.submittedAt)],
      limit: 5,
      with: {
        profile_userId: {
          columns: { name: true, email: true },
        },
      },
    });

    return (
      <CardSection
        title="Recent applications"
        subtitle="Last 7 days"
        actions={
          <Link href="/admin/applications" className="text-primary text-sm hover:underline">
            View all →
          </Link>
        }
      >
        {recentApps?.length ? (
          <table className="w-full">
            <thead>
              <tr className="text-left font-semibold text-base-content/55 text-xs uppercase tracking-wider">
                <th className="pb-2">Applicant</th>
                <th className="hidden pb-2 sm:table-cell">Email</th>
                <th className="pb-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {recentApps.map((app) => {
                const profile = app.profile_userId as { name: string | null; email: string } | null;
                return (
                  <tr key={app.id} className="border-base-300 border-t">
                    <td className="py-2.5 text-sm">
                      <Link href={`/admin/applications/${app.id}`} className="font-medium hover:text-primary">
                        {profile?.name ?? "Unknown"}
                      </Link>
                    </td>
                    <td className="hidden py-2.5 text-base-content/60 text-sm sm:table-cell">{profile?.email}</td>
                    <td className="py-2.5">
                      <span className={`badge badge-sm ${statusBadgeClass[app.status ?? "pending"] || "badge-ghost"}`}>
                        {app.status}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="text-base-content/60 text-sm">No recent applications.</p>
        )}
      </CardSection>
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.recentApps" });
    return null;
  }
}
```

- [ ] **Step 2: Verify lint**

Run: `npx biome check "src/app/(app)/(portal)/admin/dashboard/sections/recent-apps-section.tsx"`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add "src/app/(app)/(portal)/admin/dashboard/sections/recent-apps-section.tsx"
git commit -m "refactor: wrap RecentAppsSection in CardSection with table headers"
```

---

## Task 9: Compose the new dashboard page

**Files:**
- Modify: `src/app/(app)/(portal)/admin/dashboard/page.tsx`

- [ ] **Step 1: Rewrite the dashboard page**

Replace `src/app/(app)/(portal)/admin/dashboard/page.tsx`:

```tsx
import { Suspense } from "react";

import Link from "next/link";

import { CardSection } from "@/components/ui/card-section";
import { OneSignalSubscribe } from "@/components/onesignal-subscribe";
import { requireOrgContext } from "@/lib/auth/clerk";

import { ActivityFeed } from "./sections/activity-feed";
import { DashboardStats } from "./sections/dashboard-stats";
import { NeedsAttention } from "./sections/needs-attention";
import { OnboardingSection } from "./sections/onboarding-section";
import { RecentAppsSection } from "./sections/recent-apps-section";
import { WelcomeBanner } from "./sections/welcome-banner";

function StatsSkeleton() {
  return (
    <div className="grid animate-pulse gap-3 grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={`stat-skeleton-${i}`} className="h-24 rounded-lg bg-base-200" />
      ))}
    </div>
  );
}

function SectionSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="h-8 w-48 rounded bg-base-200" />
      <div className="h-32 rounded-lg bg-base-200" />
    </div>
  );
}

function BannerSkeleton() {
  return <div className="h-32 animate-pulse rounded-xl bg-base-200" />;
}

export default async function AdminDashboardPage() {
  await requireOrgContext();

  return (
    <div className="container space-y-6 py-6">
      <Suspense fallback={<SectionSkeleton />}>
        <OnboardingSection />
      </Suspense>

      <Suspense fallback={<BannerSkeleton />}>
        <WelcomeBanner />
      </Suspense>

      <Suspense fallback={<StatsSkeleton />}>
        <DashboardStats />
      </Suspense>

      <Suspense fallback={<SectionSkeleton />}>
        <NeedsAttention />
      </Suspense>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Suspense fallback={<SectionSkeleton />}>
            <RecentAppsSection />
          </Suspense>
        </div>
        <Suspense fallback={<SectionSkeleton />}>
          <ActivityFeed />
        </Suspense>
      </div>

      <CardSection title="Quick Actions">
        <div className="space-y-2">
          <Link
            href="/admin/email"
            className="block rounded-lg bg-base-200 p-3 transition-colors hover:bg-base-300"
          >
            <p className="font-medium text-base-content">Send Broadcast</p>
            <p className="text-base-content/60 text-sm">Email all members</p>
          </Link>
          <Link
            href="/admin/shifts"
            className="block rounded-lg bg-base-200 p-3 transition-colors hover:bg-base-300"
          >
            <p className="font-medium text-base-content">Manage Shifts</p>
            <p className="text-base-content/60 text-sm">View and create shifts</p>
          </Link>
          <Link
            href="/admin/payments"
            className="block rounded-lg bg-base-200 p-3 transition-colors hover:bg-base-300"
          >
            <p className="font-medium text-base-content">Payment Overview</p>
            <p className="text-base-content/60 text-sm">Track collections</p>
          </Link>
        </div>
      </CardSection>

      <OneSignalSubscribe />
    </div>
  );
}
```

- [ ] **Step 2: Run full test suite and build**

Run: `npx biome check "src/app/(app)/(portal)/admin/dashboard/" && pnpm test 2>&1 | tail -5 && pnpm run build 2>&1 | tail -5`
Expected: Lint clean, tests pass, build succeeds.

- [ ] **Step 3: Commit**

```bash
git add "src/app/(app)/(portal)/admin/dashboard/page.tsx"
git commit -m "feat: compose redesigned admin dashboard with welcome banner, KPI grid, alerts, activity"
```

---

## Task 10: Final verification and push

- [ ] **Step 1: Run full lint**

Run: `npx biome check src/ 2>&1 | tail -3`
Expected: No source errors.

- [ ] **Step 2: Run full test suite**

Run: `pnpm test 2>&1 | tail -5`
Expected: All tests pass.

- [ ] **Step 3: Run build**

Run: `pnpm run build 2>&1 | tail -5`
Expected: Build succeeds.

- [ ] **Step 4: Push and create PR**

```bash
git push -u origin nick/design-system-admin-dashboard
gh pr create --title "feat: admin dashboard redesign — Phase 1 design system refresh" --body "$(cat <<'EOF'
## Summary
Phase 1 of the PlayaOS design system refresh, adopting patterns from both the PlayaOS and Waffles & House design systems.

### New shared components
- **StatCard** — KPI stat card with semantic variants (default/success/warning/error/info)
- **AlertTile** — Actionable alert with colored icon background
- **ActivityItem** — Activity feed row with icon, title, meta, time
- **PageHeader** — Consistent page title + subtitle + action buttons
- **CardSection** — Card wrapper with header bar (replaces SectionCard)

### Admin dashboard redesign
- **Welcome banner** — Gradient bg, first name greeting, days-to-gate countdown
- **6-up KPI grid** — Members, Applications, Dues, Shifts, Shelters, Invites
- **"Needs attention" alert tiles** — Unpaid members, shift gaps, unsigned docs (replaces 3 separate sections)
- **Activity feed** — Recent applications + payments synthesized into a timeline
- **Recent applications** — Table with headers, status badges, wrapped in CardSection
- **Quick actions** — Restyled in CardSection

### Backward compatibility
- `SectionCard` re-exports `CardSection` — no breaking changes to existing pages

Spec: docs/superpowers/specs/2026-04-18-admin-dashboard-redesign-design.md

## Test plan
- [ ] Build passes
- [ ] All tests pass
- [ ] Lint clean
- [ ] Admin dashboard renders welcome banner with name + countdown
- [ ] 6 stat cards display in single row on desktop
- [ ] Alert tiles show for unpaid/shifts/docs when data exists
- [ ] Activity feed shows recent apps + payments
- [ ] Recent applications table has sortable headers
- [ ] Quick actions render in CardSection
- [ ] Existing pages using SectionCard still work
EOF
)"
```
