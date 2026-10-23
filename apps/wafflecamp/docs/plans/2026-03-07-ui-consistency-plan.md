# UI Consistency Standardization — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Codify 8 standard UI patterns in a rules file, create a StatCard component, and sweep ~45-55 admin files to eliminate visual inconsistencies.

**Architecture:** Create `.cursor/rules/ui-standards.mdc` as the source of truth for UI patterns. Create one new component (`StatCard`). Then sweep files in batches grouped by pattern type — each batch is a separate commit for easy review/revert.

**Tech Stack:** DaisyUI, Tailwind CSS, Lucide icons, Next.js

---

## Task 1: Create UI Standards Rules File

**Files:**
- Create: `.cursor/rules/ui-standards.mdc`

**Step 1: Create the rules file**

```markdown
---
description: UI component standards for admin pages - cards, buttons, alerts, modals, badges, spacing, tables, forms
globs: src/app/(portal)/admin/**/*.tsx, src/components/**/*.tsx
---

# UI Standards

## Cards

| Variant | Classes | Use For |
|---------|---------|---------|
| Primary | `card bg-base-100 shadow` + `card-body` | Main content containers |
| Secondary | `card bg-base-200` + `card-body` | Nested/stat cards |
| Status | `card border border-{color}/30 bg-{color}/10` + `card-body` | Persistent status displays |

Never use `rounded-lg border border-base-300 bg-base-100 shadow-sm` — use `card bg-base-100 shadow` instead.
Always use `card-body` for inner padding — never raw `p-6` on cards.

## Buttons

| Context | Classes |
|---------|---------|
| Page CTA | `btn btn-primary` (default size) |
| Inline/form | `btn btn-primary btn-sm` |
| Table row | `btn btn-ghost btn-xs` or `btn btn-xs` |
| Destructive | `btn btn-error btn-sm` or `btn btn-error btn-outline btn-sm` |
| Icon-only | `btn btn-ghost btn-sm btn-square` |

## Alerts

| Type | Pattern |
|------|---------|
| Ephemeral feedback | `<div role="alert" className="alert alert-{variant}">` |
| Persistent status | `card border border-{color}/30 bg-{color}/10` + `card-body` |

Colors: success, warning, error, info, primary.
Never use raw `bg-yellow-500/10` or `bg-error/10` — use DaisyUI alert or status card pattern.

## Modals

- `<dialog className="modal">` with `ref.showModal()`
- `<div className="modal-box {size}">` — sizes: `max-w-md`, `max-w-2xl`, `max-w-4xl`
- Close button: `btn btn-ghost btn-sm btn-square` with X icon, top-right
- Backdrop: `<form method="dialog" className="modal-backdrop">`

## Badges

| Context | Classes |
|---------|---------|
| Inline status | `badge badge-sm badge-{color}` |
| Standalone count | `badge badge-{color}` (default size) |

Never use `badge-xs`.

## Spacing

| Context | Classes |
|---------|---------|
| Page sections | `space-y-6` |
| Card body | `card-body` |
| Within card | `space-y-4` |
| Grid gaps | `gap-4` |

## Tables

- Simple data: `<div className="overflow-x-auto"><table className="table">`
- Paginated/sortable: DataTable from `@/components/data-table`

## Form Inputs

All inputs get `bg-base-200` for contrast against bg-base-100 cards:
- `input input-bordered w-full bg-base-200`
- `select select-bordered w-full bg-base-200`
- `textarea textarea-bordered w-full bg-base-200`

Never add redundant `border border-base-300` on top of `input-bordered`.

For forms with 4+ fields, group related fields:
- Section wrapper: `<div className="rounded-lg border border-base-300 p-4 space-y-4">`
- Section heading: `<h3 className="font-medium text-sm">Section Name</h3>`
- Between groups: `<div className="divider" />`
```

**Step 2: Commit**

```bash
git add .cursor/rules/ui-standards.mdc
git commit -m "docs: add UI standards rules file for admin consistency"
```

---

## Task 2: Create StatCard Component

**Files:**
- Create: `src/components/stat-card.tsx`

**Step 1: Create the component**

```tsx
import { cn } from "@/lib/utils";

const VARIANT_CLASSES = {
  default: "card bg-base-200",
  success: "card border border-success/30 bg-success/10",
  warning: "card border border-warning/30 bg-warning/10",
  error: "card border border-error/30 bg-error/10",
  info: "card border border-info/30 bg-info/10",
} as const;

interface StatCardProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string | number;
  variant?: keyof typeof VARIANT_CLASSES;
}

export function StatCard({ icon: Icon, label, value, variant = "default" }: StatCardProps) {
  return (
    <div className={cn(VARIANT_CLASSES[variant])}>
      <div className="card-body">
        <div className="flex items-center gap-2">
          <Icon className="h-5 w-5 text-base-content/60" />
          <span className="text-base-content/60 text-sm">{label}</span>
        </div>
        <p className="font-bold text-2xl">{value}</p>
      </div>
    </div>
  );
}
```

**Step 2: Verify it builds**

Run: `npx biome check src/components/stat-card.tsx`
Expected: No errors

**Step 3: Commit**

```bash
git add src/components/stat-card.tsx
git commit -m "feat: add StatCard component for consistent stat displays"
```

---

## Task 3: Sweep — Cards (Dashboard, Logistics, Export, Vendor Form, Budget Form)

**Files:**
- Modify: `src/app/(portal)/admin/dashboard/page.tsx`
- Modify: `src/app/(portal)/admin/logistics/page.tsx`
- Modify: `src/app/(portal)/admin/export/page.tsx`
- Modify: `src/app/(portal)/admin/vendors/vendor-form.tsx`
- Modify: `src/app/(portal)/admin/budget/budget-item-form.tsx`

**Step 1: Dashboard — Replace custom cards with DaisyUI cards**

In `dashboard/page.tsx`:

Line 283: Replace `rounded-lg border border-base-300 bg-base-100 shadow-sm` with `card bg-base-100 shadow`
Line 284: Replace `border-base-300 border-b p-6` with `card-body border-b border-base-300`
Line 287: Replace `p-6` with `card-body`
Line 322: Replace `rounded-lg border border-base-300 bg-base-100 shadow-sm` with `card bg-base-100 shadow`
Line 323: Replace `border-base-300 border-b p-6` with `card-body border-b border-base-300`
Line 326: Replace `space-y-2 p-6` with `card-body space-y-2`

Lines 329, 336, 343: Replace `block rounded-lg border border-base-300 bg-gray-50 p-3 transition-colors hover:bg-gray-100` with `block rounded-lg bg-base-200 p-3 transition-colors hover:bg-base-300`

**Step 2: Logistics — Replace shadow-sm with shadow**

In `logistics/page.tsx`, find-and-replace across the file:
- Replace `card border border-base-300 bg-base-100 shadow-sm` with `card bg-base-100 shadow`
- Lines affected: 42, 53, 64, 79, 94, 108, 155, 177, 206, 227
- Line 94 also has `transition-shadow hover:shadow-md` — keep the hover, just change the base: `card bg-base-100 shadow transition-shadow hover:shadow-md`

**Step 3: Export — Replace border-2 with status card pattern**

In `export/page.tsx`:
- Line 60: Replace `card border-2 border-primary bg-base-100 shadow` with `card border border-primary/30 bg-primary/10`
- Line 73: Replace `card border-2 border-secondary bg-base-100 shadow` with `card border border-secondary/30 bg-secondary/10`
- Line 93: Replace `card border-2 border-secondary bg-base-100 shadow` with `card border border-secondary/30 bg-secondary/10`

**Step 4: Vendor Form — Replace custom card**

In `vendor-form.tsx`:
- Line 37: Replace `rounded-lg border border-base-300 bg-base-100 shadow-sm` with `card bg-base-100 shadow`
- Line 38: Replace `border-base-300 border-b p-6` with `card-body border-b border-base-300`
- Line 41: Replace `p-6` with `card-body`

**Step 5: Budget Item Form — Replace custom card**

In `budget-item-form.tsx`:
- Line 40: Replace `rounded-lg border border-base-300 bg-base-100 shadow-sm` with `card bg-base-100 shadow`
- Line 41: Replace `border-base-300 border-b p-6` with `card-body border-b border-base-300`
- Line 44: Replace `p-6` with `card-body`

**Step 6: Verify build**

Run: `pnpm run build`
Expected: No errors

**Step 7: Commit**

```bash
git add src/app/\(portal\)/admin/dashboard/page.tsx src/app/\(portal\)/admin/logistics/page.tsx src/app/\(portal\)/admin/export/page.tsx src/app/\(portal\)/admin/vendors/vendor-form.tsx src/app/\(portal\)/admin/budget/budget-item-form.tsx
git commit -m "fix(ui): standardize card patterns across admin pages"
```

---

## Task 4: Sweep — Alerts

**Files:**
- Modify: `src/app/(portal)/admin/tasks/task-detail-modal.tsx`
- Modify: `src/app/(portal)/admin/settings/page.tsx`

**Step 1: Tasks detail modal — Replace custom error div with DaisyUI alert**

In `task-detail-modal.tsx`, line 242:

Replace:
```tsx
{error && <div className="mt-2 rounded bg-error/10 p-3 text-error text-sm">{error}</div>}
```

With:
```tsx
{error && <div role="alert" className="alert alert-error mt-2 text-sm">{error}</div>}
```

**Step 2: Settings page — Replace custom warning with DaisyUI alert**

In `settings/page.tsx`, lines 52-58:

Replace:
```tsx
<div className="card border-yellow-500/50 bg-yellow-500/10">
  <div className="card-body flex-row items-center gap-3 py-4">
    <AlertTriangle className="h-5 w-5 text-yellow-600" />
    <p className="text-sm text-yellow-700 dark:text-yellow-400">
      Changes made here affect the entire system. Please proceed with caution.
    </p>
  </div>
</div>
```

With:
```tsx
<div role="alert" className="alert alert-warning">
  <AlertTriangle className="h-5 w-5" />
  <span className="text-sm">
    Changes made here affect the entire system. Please proceed with caution.
  </span>
</div>
```

**Step 3: Search for any other custom alert patterns**

Run: `npx biome check src/app/\(portal\)/admin/tasks/task-detail-modal.tsx src/app/\(portal\)/admin/settings/page.tsx`
Expected: Clean

**Step 4: Commit**

```bash
git add src/app/\(portal\)/admin/tasks/task-detail-modal.tsx src/app/\(portal\)/admin/settings/page.tsx
git commit -m "fix(ui): standardize alerts to DaisyUI alert component"
```

---

## Task 5: Sweep — Badges

**Files:**
- Modify: `src/app/(portal)/admin/settings/teams/team-card.tsx`
- Search and modify any other `badge-xs` files

**Step 1: Team card — Replace badge-xs with badge-sm**

In `team-card.tsx`, line 299:

Replace: `badge badge-primary badge-xs gap-0.5`
With: `badge badge-primary badge-sm gap-0.5`

**Step 2: Find all other badge-xs occurrences in admin**

Run a grep for `badge-xs` across `src/app/(portal)/admin/` and replace each with `badge-sm`.

**Step 3: Commit**

```bash
git add -u src/app/\(portal\)/admin/
git commit -m "fix(ui): standardize badge sizes to badge-sm minimum"
```

---

## Task 6: Sweep — StatCard Adoption

**Files:**
- Modify: `src/app/(portal)/admin/kitchen/page.tsx`

**Step 1: Replace inline stat cards with StatCard component**

In `kitchen/page.tsx`, replace lines 65-95:

Replace:
```tsx
<div className="grid gap-4 md:grid-cols-3">
  <div className="card bg-base-200">
    <div className="card-body">
      <div className="flex items-center gap-2">
        <Calendar className="h-5 w-5 text-primary" />
        <span className="text-base-content/60 text-sm">Menu Items</span>
      </div>
      <p className="font-bold text-2xl">{menuItems?.length ?? 0}</p>
    </div>
  </div>

  <div className="card bg-base-200">
    <div className="card-body">
      <div className="flex items-center gap-2">
        <Utensils className="h-5 w-5 text-secondary" />
        <span className="text-base-content/60 text-sm">Daily Notes</span>
      </div>
      <p className="font-bold text-2xl">{dailyNotes?.length ?? 0}</p>
    </div>
  </div>

  <div className="card bg-base-200">
    <div className="card-body">
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-5 w-5 text-warning" />
        <span className="text-base-content/60 text-sm">Days with Alerts</span>
      </div>
      <p className="font-bold text-2xl">{allergyAlerts?.length ?? 0}</p>
    </div>
  </div>
</div>
```

With:
```tsx
<div className="grid gap-4 md:grid-cols-3">
  <StatCard icon={Calendar} label="Menu Items" value={menuItems?.length ?? 0} />
  <StatCard icon={Utensils} label="Daily Notes" value={dailyNotes?.length ?? 0} />
  <StatCard icon={AlertTriangle} label="Days with Alerts" value={allergyAlerts?.length ?? 0} variant="warning" />
</div>
```

Add import at top of file:
```tsx
import { StatCard } from "@/components/stat-card";
```

Remove `Calendar`, `Utensils`, `AlertTriangle` from Lucide imports only if they're no longer used elsewhere in the file (check first).

**Step 2: Check for other stat card patterns in dashboard/headcounts**

Search for other inline stat displays. If `dashboard/page.tsx` uses an `AdminStats` component, check if it can delegate to StatCard internally — but only modify if the pattern matches. Don't force it.

**Step 3: Commit**

```bash
git add src/app/\(portal\)/admin/kitchen/page.tsx src/components/stat-card.tsx
git commit -m "refactor(ui): adopt StatCard component in kitchen page"
```

---

## Task 7: Sweep — Buttons

**Files:**
- Modify: `src/app/(portal)/admin/members/invite-banner.tsx`
- Check: `src/app/(portal)/admin/kitchen/page.tsx`

**Step 1: Invite banner — Upgrade page-level CTA to default size**

In `invite-banner.tsx`, line 157:

Replace: `btn btn-sm btn-primary`
With: `btn btn-primary`

**Step 2: Kitchen page — Check AI Briefing button**

In `kitchen/page.tsx`, line 58: `btn btn-primary btn-sm` — this is a page-level CTA link. Replace with `btn btn-primary`.

**Step 3: Commit**

```bash
git add src/app/\(portal\)/admin/members/invite-banner.tsx src/app/\(portal\)/admin/kitchen/page.tsx
git commit -m "fix(ui): standardize page-level CTA buttons to default size"
```

---

## Task 8: Sweep — Input Backgrounds

**Files:**
- All admin form files (~15-20 files)

**Step 1: Global find-and-replace for input backgrounds**

Search across `src/app/(portal)/admin/` and `src/components/` for:
- `input input-bordered w-full` → `input input-bordered w-full bg-base-200`
- `select select-bordered w-full` → `select select-bordered w-full bg-base-200`
- `textarea textarea-bordered w-full` → `textarea textarea-bordered w-full bg-base-200`

Also handle size variants:
- `input input-bordered w-36` → `input input-bordered w-36 bg-base-200`
- `input input-bordered w-48` → `input input-bordered w-48 bg-base-200`
- `select select-bordered w-32` → `select select-bordered w-32 bg-base-200`
- `input input-bordered input-sm` → `input input-bordered input-sm bg-base-200`

**Important:** Do NOT add `bg-base-200` to inputs that already have a custom background (e.g., search inputs in filter bars that intentionally look different). Check each file.

**Step 2: Remove redundant borders from add-member-form**

In `add-member-form.tsx`, lines 43, 55, 67, 74, 84, 101:

Remove `border border-base-300` from each input/select. For example:
- `input input-bordered w-36 border border-base-300` → `input input-bordered w-36 bg-base-200`
- `select select-bordered w-32 border border-base-300` → `select select-bordered w-32 bg-base-200`

**Step 3: Verify build**

Run: `pnpm run build`
Expected: No errors

**Step 4: Commit**

```bash
git add -u src/app/\(portal\)/admin/ src/components/
git commit -m "fix(ui): add bg-base-200 to form inputs for contrast"
```

---

## Task 9: Sweep — Form Grouping (Long Forms)

**Files:**
- Modify: `src/app/(portal)/admin/members/[id]/admin-profile-editor.tsx`
- Modify: `src/app/(portal)/admin/vendors/vendor-form.tsx`

**Step 1: Admin Profile Editor — Add section grouping**

Read the current file structure first. Then wrap related fieldsets in bordered groups with section headings and dividers between them. The exact grouping:

- **Role & Status** section: role select, status select
- **Admin Permissions** section: admin role checkboxes (only shown if role=admin)

Add `<h3 className="font-medium text-sm">` headings and `<div className="rounded-lg border border-base-300 p-4 space-y-4">` wrappers around each group. Add `<div className="divider" />` between groups.

**Step 2: Vendor Form — Add section grouping**

Group the ~10 fields into:
- **Company Info**: name, service type, vendor type
- **Contact**: contact name, email, phone, website
- **Notes**: notes textarea

Same pattern: section headings + bordered wrappers + dividers.

**Step 3: Verify build**

Run: `pnpm run build`
Expected: No errors

**Step 4: Commit**

```bash
git add src/app/\(portal\)/admin/members/\[id\]/admin-profile-editor.tsx src/app/\(portal\)/admin/vendors/vendor-form.tsx
git commit -m "fix(ui): add form section grouping for long forms"
```

---

## Task 10: Sweep — Spacing

**Files:**
- Modify: `src/app/(portal)/admin/kitchen/page.tsx`

**Step 1: Kitchen page — Standardize page spacing**

In `kitchen/page.tsx`, line 48:

Replace: `space-y-8`
With: `space-y-6`

**Step 2: Commit**

```bash
git add src/app/\(portal\)/admin/kitchen/page.tsx
git commit -m "fix(ui): standardize page spacing to space-y-6"
```

---

## Task 11: Final Verification

**Step 1: Run full lint check**

Run: `npx biome check --write src/app/\(portal\)/admin/ src/components/stat-card.tsx .cursor/rules/ui-standards.mdc`
Expected: All files clean

**Step 2: Run TypeScript build**

Run: `pnpm run build`
Expected: Build succeeds

**Step 3: Run tests**

Run: `pnpm test`
Expected: All tests pass (className changes shouldn't break any tests, but verify)

**Step 4: Fix any issues**

Address any type errors, lint issues, or test failures.

**Step 5: Commit fixes if needed**

```bash
git add -A
git commit -m "fix: address lint and build issues from UI consistency sweep"
```

---

## Summary

| Task | Description | Files | Commit |
|------|-------------|-------|--------|
| 1 | UI Standards rules file | `.cursor/rules/ui-standards.mdc` | `docs:` |
| 2 | StatCard component | `src/components/stat-card.tsx` | `feat:` |
| 3 | Card sweep | dashboard, logistics, export, vendor, budget | `fix(ui):` |
| 4 | Alert sweep | tasks modal, settings page | `fix(ui):` |
| 5 | Badge sweep | team-card + any badge-xs files | `fix(ui):` |
| 6 | StatCard adoption | kitchen page | `refactor(ui):` |
| 7 | Button sweep | invite-banner, kitchen | `fix(ui):` |
| 8 | Input backgrounds | ~15-20 form files | `fix(ui):` |
| 9 | Form grouping | admin-profile-editor, vendor-form | `fix(ui):` |
| 10 | Spacing | kitchen page | `fix(ui):` |
| 11 | Final verification | All files | `fix:` (if needed) |
