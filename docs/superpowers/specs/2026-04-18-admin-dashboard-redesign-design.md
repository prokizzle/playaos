# Admin Dashboard Redesign — Phase 1

> Design spec for the admin dashboard visual refresh, adopting patterns from both the PlayaOS and Waffles & House design systems.

## Goal

Refresh the admin dashboard from a flat, data-heavy layout to a scannable, personality-rich command center. Introduce 5 shared components that become the foundation for Phase 2 (member dashboard) and Phase 3 (login + tables).

## Phasing

| Phase | Scope | Status |
|-------|-------|--------|
| **1 (this spec)** | Shared components + admin dashboard + badge styling | Design approved |
| 2 | Member dashboard + sidebar nav | Planned |
| 3 | Login screens + table styling | Planned |

## Shared Components

All new components live in `src/components/ui/`.

### StatCard

```tsx
interface StatCardProps {
  icon: string;        // Lucide icon name
  label: string;       // e.g. "Members"
  value: string;       // e.g. "87"
  sub?: string;        // e.g. "+4 this month"
  variant?: "default" | "success" | "warning" | "error" | "info";
}
```

- **Default variant:** `card bg-base-100 shadow` (Waffles pattern — shadow-based, not bordered)
- **Semantic variants:** `border border-{color}/30 bg-{color}/10` for status-tinted cards
- **Layout:** Icon + label top row, bold value, muted sub
- **Icon:** 16px, `text-base-content/60`
- **Value:** `font-bold text-2xl`
- **Sub:** `text-xs text-base-content/50`

### AlertTile

```tsx
interface AlertTileProps {
  icon: string;        // Lucide icon name
  iconColor: "warning" | "error" | "info" | "success";
  title: string;       // e.g. "14 members attending, unpaid"
  href?: string;       // link target
}
```

- **Layout:** Colored icon background (rounded-lg, `bg-{color}/10 text-{color}`) + title + "View →"
- **Card:** `card bg-base-100 shadow transition-shadow hover:shadow-md`
- **Icon:** 20px inside colored tile

### ActivityItem

```tsx
interface ActivityItemProps {
  icon: string;        // Lucide icon name
  title: string;       // e.g. "Kate paid dues ($650)"
  meta?: string;       // e.g. "via Stripe"
  time: string;        // e.g. "2m ago"
}
```

- **Layout:** Icon in `bg-base-200 rounded-lg p-2` + title (font-medium) + meta/time (text-xs, muted)
- **Divider:** `divide-y divide-base-300` between items

### PageHeader

```tsx
interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}
```

- **Title:** `font-bold text-2xl sm:text-3xl`
- **Subtitle:** `text-base-content/60 text-sm sm:text-base`
- **Actions:** Right-aligned, flex row with gap-2
- **Layout:** `flex items-center justify-between gap-4`

### CardSection

```tsx
interface CardSectionProps {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}
```

- **Card:** `card bg-base-100 shadow`
- **Header:** `card-body border-base-300 border-b flex-row items-center justify-between` (title + optional subtitle + actions)
- **Body:** `card-body`
- **Migration:** `SectionCard` becomes a re-export alias for backward compatibility

## Admin Dashboard Layout

Page: `src/app/(app)/(portal)/admin/dashboard/page.tsx`

### Section 1: Welcome Banner

```
┌─────────────────────────────────────────────────────────┐
│ bg-gradient-to-br from-primary/20 to-secondary/20       │
│                                                         │
│ Welcome back                                            │
│ Hi, {firstName}!                     [Export] [Broadcast]│
│ {daysToGate} days to gate · {campName}                  │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

- Server component — fetches profile name, camp year dates
- Gradient background with rounded-xl, padding
- Actions: "Export" (outline) and "Send broadcast" (primary) buttons

### Section 2: KPI Grid

```
┌──────────┬──────────┬──────────┬──────────┬──────────┬──────────┐
│ Members  │ Apps     │ Dues     │ Shifts   │ Shelters │ Invites  │
│ 87       │ 23       │ $42.8k   │ 72%      │ 6        │ 9        │
│ +4 month │ 14 pend  │ 68% tgt  │ 108/150  │ avail    │ awaiting │
└──────────┴──────────┴──────────┴──────────┴──────────┴──────────┘
```

- `grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3`
- Each cell is a `StatCard`
- Data from existing `dashboard-stats.tsx` queries (add shelter + invite counts)

### Section 3: Needs Attention

```
NEEDS ATTENTION (uppercase heading)
┌──────────────────┬──────────────────┬──────────────────┐
│ 💲 14 unpaid     │ ⚠️ Shift gaps    │ 📄 Unsigned docs │
│ View →           │ View →           │ View →           │
└──────────────────┴──────────────────┴──────────────────┘
```

- `AlertTile` components in a 3-col grid
- Replaces: `unpaid-section.tsx`, `liability-section.tsx`, `shift-gap-section.tsx`
- Each tile links to the relevant admin page
- Section heading: `font-semibold text-sm uppercase tracking-wider text-base-content/70`

### Section 4: Two-Column Content

```
┌────────────────────────────────┬──────────────────┐
│ Recent Applications            │ Activity         │
│ Last 7 days        [View all→] │                  │
│ ┌──────┬────────┬────────────┐ │ 📋 Kate paid..  │
│ │Name  │Referrer│Status      │ │    via Stripe·2m │
│ │Alice │Bob     │🟡 Pending  │ │ 📋 Dusty app.. │
│ │Carol │—       │🟢 Approved │ │    applied · 1h  │
│ └──────┴────────┴────────────┘ │ ...              │
└────────────────────────────────┴──────────────────┘
```

- Left (2/3): `CardSection` with recent applications table
- Right (1/3): `CardSection` with `ActivityItem` list
- `grid grid-cols-1 lg:grid-cols-3 gap-4`, left column `lg:col-span-2`

### Section 5: Quick Actions (restyled)

- Kept from current dashboard but wrapped in `CardSection`
- Rows: `bg-base-200 hover:bg-base-300 rounded-lg p-3`

## Data Sources

All existing queries in `dashboard-stats.tsx` are reused. New queries needed:

| Query | Source | Purpose |
|-------|--------|---------|
| Shelter availability | `shelters` table, current year | StatCard: available spots |
| Open invites | `profiles` where `invitedAt IS NULL` + invitable status | StatCard: awaiting response |
| Recent activity | Synthesized from recent applications + payments + document signatures | Activity feed (last 5 events) |
| Days to gate | Camp year `startDate` - today | Welcome banner countdown |

## Styling Rules

- **Shadows:** `shadow` default on cards (upgrade from `shadow-sm`). Hover: `shadow-md`.
- **Badges:** Pill with `color-mix` tinted backgrounds per PlayaOS design system tokens.
- **Section headings:** `uppercase tracking-wider text-sm text-base-content/70 font-semibold`
- **Spacing:** `space-y-6` between sections. `gap-3` for stat/alert grids.
- **No breaking changes:** `SectionCard` re-exports `CardSection`.

## Files Changed

### New files
- `src/components/ui/stat-card.tsx`
- `src/components/ui/alert-tile.tsx`
- `src/components/ui/activity-item.tsx`
- `src/components/ui/page-header.tsx`
- `src/components/ui/card-section.tsx`
- `src/app/(app)/(portal)/admin/dashboard/sections/welcome-banner.tsx`
- `src/app/(app)/(portal)/admin/dashboard/sections/needs-attention.tsx`
- `src/app/(app)/(portal)/admin/dashboard/sections/activity-feed.tsx`

### Modified files
- `src/app/(app)/(portal)/admin/dashboard/page.tsx` — new layout
- `src/app/(app)/(portal)/admin/dashboard/sections/dashboard-stats.tsx` — 6-up grid, add shelter/invite queries
- `src/app/(app)/(portal)/admin/dashboard/sections/recent-apps-section.tsx` — wrap in CardSection
- `src/components/ui/section-card.tsx` — re-export as CardSection alias

### Removed files
- `src/app/(app)/(portal)/admin/dashboard/sections/unpaid-section.tsx` — replaced by AlertTile
- `src/app/(app)/(portal)/admin/dashboard/sections/liability-section.tsx` — replaced by AlertTile
- `src/app/(app)/(portal)/admin/dashboard/sections/shift-gap-section.tsx` — replaced by AlertTile

## Out of Scope (Phase 2+)

- Member dashboard redesign
- Sidebar grouped navigation
- Login screen refinement
- Table styling across all pages
- Dark theme adjustments
