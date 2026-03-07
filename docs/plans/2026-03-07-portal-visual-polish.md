# Portal Visual Polish — Raised Card on Muted Background

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Apply a consistent "raised card on muted background" visual pattern across all ~93 portal pages (admin + member).

**Architecture:** Create a thin `SectionCard` server component that standardizes the `card bg-base-100 shadow-sm` pattern with optional title/actions/noPadding props. Pages replace manual `rounded-lg border border-base-300 bg-base-100 shadow-sm` divs and bare content divs with `SectionCard`. Page headers/titles stay floating on the `bg-base-200` background (no card). Tables get `noPadding` for edge-to-edge layout. Both layouts already set `bg-base-200` as the outer background — this plan only touches the card surface layer.

**Tech Stack:** Next.js 15 App Router, DaisyUI v5, Tailwind CSS v4, TypeScript. `cn()` from `src/lib/utils.ts`. No tests needed — this is pure visual polish with no logic changes.

---

## Rules for Every Task

Before touching any page, read it first. Apply these rules:

1. **Page header** (h1 + subtitle + action buttons): Leave floating on `bg-base-200`. No card wrapper.
2. **Every content section**: Wrap in `<SectionCard>` or ensure it uses `card bg-base-100 shadow-sm`.
3. **Tables / full-bleed content**: `<SectionCard noPadding>` so the table goes edge-to-edge.
4. **Forms**: `<SectionCard title="...">` with the form inside card-body.
5. **Already correct** (`card bg-base-100 shadow` or `card bg-base-100 shadow-sm`): Leave alone or just verify shadow is `shadow-sm`.
6. **DaisyUI `card` + `card-body`** already in use: Keep — `SectionCard` is an alias for the same pattern.
7. Do NOT change page data-fetching logic, imports unrelated to UI, or component behavior.

---

## Task 1: Create `SectionCard` component

**Files:**
- Create: `src/components/ui/section-card.tsx`

**Step 1: Create the component**

```tsx
import { cn } from "@/lib/utils";

interface SectionCardProps {
  title?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** Remove card-body padding — use for tables and other edge-to-edge content */
  noPadding?: boolean;
}

export function SectionCard({ title, actions, children, className, noPadding }: SectionCardProps) {
  return (
    <div className="card bg-base-100 shadow-sm">
      {(title || actions) && (
        <div className="flex items-center justify-between border-b border-base-300 px-6 py-4">
          {title && <h2 className="font-semibold text-lg">{title}</h2>}
          {actions && <div className="flex gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn(noPadding ? "" : "card-body", className)}>{children}</div>
    </div>
  );
}
```

**Step 2: Verify it compiles**

```bash
npx tsc --noEmit 2>&1 | head -20
```

Expected: no errors for this file.

**Step 3: Commit**

```bash
git add src/components/ui/section-card.tsx
git commit -m "feat(ui): add SectionCard component for raised card pattern"
```

---

## Task 2: Admin dashboard

**Files:**
- Modify: `src/app/(portal)/admin/dashboard/page.tsx`

**Context:** The admin dashboard uses `rounded-lg border border-base-300 bg-base-100 shadow-sm` in two places (Recent Applications, Quick Actions). These need replacing. The `AdminStats`, `LiabilityAlerts`, `ShiftGapMembers`, `UnpaidMembers` components handle their own card styling — leave them alone.

**Step 1: Read the file**

```bash
# already done — lines 365–434 have the two cards
```

**Step 2: Replace the two manual card divs**

In `src/app/(portal)/admin/dashboard/page.tsx`:

1. Add import at top:
   ```tsx
   import { SectionCard } from "@/components/ui/section-card";
   ```

2. Replace `<div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">` + its inner structure for **Recent Applications** (lines ~367–403) with:
   ```tsx
   <SectionCard title="Recent Applications">
     {recentApps?.length ? (
       <div className="space-y-3">
         {recentApps.map((app) => {
           const profile = app.profile as { name: string | null; email: string } | null;
           return (
             <div key={app.id} className="flex items-center justify-between">
               <div>
                 <Link
                   href={`/admin/applications/${app.id}`}
                   className="font-medium text-base-content hover:text-primary hover:underline"
                 >
                   {profile?.name}
                 </Link>
                 <p className="text-base-content/60 text-sm">{profile?.email}</p>
               </div>
               <span className={`badge ${statusBadgeClass[app.status ?? "pending"] || "bg-gray-100 text-gray-800"}`}>
                 {app.status}
               </span>
             </div>
           );
         })}
       </div>
     ) : (
       <p className="text-base-content/60">No recent applications.</p>
     )}
     <Link href="/admin/applications" className="mt-4 block text-primary text-sm hover:underline">
       View all applications →
     </Link>
   </SectionCard>
   ```

3. Replace the **Quick Actions** card similarly:
   ```tsx
   <SectionCard title="Quick Actions">
     <div className="space-y-2">
       <Link
         href="/admin/email"
         className="block rounded-lg border border-base-300 bg-base-200 p-3 transition-colors hover:bg-base-300"
       >
         <p className="font-medium text-base-content">Send Broadcast</p>
         <p className="text-base-content/60 text-sm">Email all members</p>
       </Link>
       <Link
         href="/admin/shifts"
         className="block rounded-lg border border-base-300 bg-base-200 p-3 transition-colors hover:bg-base-300"
       >
         <p className="font-medium text-base-content">Manage Shifts</p>
         <p className="text-base-content/60 text-sm">View and create shifts</p>
       </Link>
       <Link
         href="/admin/payments"
         className="block rounded-lg border border-base-300 bg-base-200 p-3 transition-colors hover:bg-base-300"
       >
         <p className="font-medium text-base-content">Payment Overview</p>
         <p className="text-base-content/60 text-sm">Track collections</p>
       </Link>
     </div>
   </SectionCard>
   ```
   Note: Quick action link items change from `bg-gray-50 hover:bg-gray-100` to `bg-base-200 hover:bg-base-300` for theme compatibility.

**Step 3: Verify**

```bash
npx tsc --noEmit 2>&1 | head -20
```

**Step 4: Commit**

```bash
git add src/app/\(portal\)/admin/dashboard/page.tsx
git commit -m "style(admin): apply raised card pattern to admin dashboard"
```

---

## Task 3: Member dashboard

**Files:**
- Modify: `src/app/(portal)/member/dashboard/page.tsx`

**Context:** Member dashboard already uses `card bg-base-100 shadow` which is fine. Main polish needed: the welcome hero banner and referral link section. The welcome banner uses `bg-gradient-to-br from-primary/20 to-secondary/20` — keep this, it's intentional. The inline `DietaryInfoCard` component at the bottom of the file uses `card bg-base-100 shadow` — leave it.

**Step 1: Read the file and identify non-card content**

The sections that need checking:
- Welcome hero (lines ~239–251): gradient div — keep as-is, intentional design
- Referral link (lines ~347–360): `card bg-base-100 shadow` — change shadow to `shadow-sm` for consistency
- Documents needed (lines ~363–378): `card bg-base-100 shadow` — change to `shadow-sm`
- Shifts card (lines ~285–296): `card bg-base-100 shadow` — change to `shadow-sm`
- Important Dates card (lines ~299–317): `card bg-base-100 shadow` — change to `shadow-sm`

**Step 2: Apply changes**

In `src/app/(portal)/member/dashboard/page.tsx`, do a global replace in the file:
- `className="card bg-base-100 shadow"` → `className="card bg-base-100 shadow-sm"`

This ensures consistent shadow depth across all cards.

**Step 3: Verify**

```bash
npx tsc --noEmit 2>&1 | head -20
```

**Step 4: Commit**

```bash
git add src/app/\(portal\)/member/dashboard/page.tsx
git commit -m "style(member): normalize card shadow depth on member dashboard"
```

---

## Task 4: Admin — members pages

**Files:**
- Modify: `src/app/(portal)/admin/members/page.tsx`
- Modify: `src/app/(portal)/admin/members/[id]/page.tsx`

**Context:** The members list page has raw `div.space-y-6` with no card wrapping around the table. The `[id]` member detail page likely has profile sections.

**Step 1: Read both files**

Read `src/app/(portal)/admin/members/page.tsx` and `src/app/(portal)/admin/members/[id]/page.tsx` in full.

**Step 2: Update `members/page.tsx`**

The `InviteUserForm`, `InviteBanner`, and `MembersTable` components need card wrappers.

Add import:
```tsx
import { SectionCard } from "@/components/ui/section-card";
```

Wrap `InviteUserForm` in a SectionCard:
```tsx
<SectionCard title="Add Member">
  <InviteUserForm />
</SectionCard>
```

Wrap `MembersTable` with noPadding (it's a full-width table):
```tsx
<SectionCard noPadding>
  <MembersTable roles={[...ROLES]} statuses={[...STATUSES]} />
</SectionCard>
```

`InviteBanner` handles its own styling — leave it.

**Step 3: Update `members/[id]/page.tsx`**

Read the file. If it has section divs using manual border/bg patterns, replace with `SectionCard`. If it delegates entirely to `AdminProfileEditor`, check that component's own card usage.

**Step 4: Verify**

```bash
npx tsc --noEmit 2>&1 | head -20
```

**Step 5: Commit**

```bash
git add src/app/\(portal\)/admin/members/
git commit -m "style(admin): apply raised card pattern to members pages"
```

---

## Task 5: Admin — applications pages

**Files:**
- Modify: `src/app/(portal)/admin/applications/page.tsx`
- Modify: `src/app/(portal)/admin/applications/[id]/page.tsx`

**Step 1: Read both files in full**

**Step 2: Apply the pattern**

- Wrap the main applications table/kanban in `<SectionCard noPadding>` if it's a table, or `<SectionCard>` if it's a component with its own padding.
- The `[id]` page likely has profile info + message thread sections — wrap each section in `<SectionCard title="...">`.

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/admin/applications/
git commit -m "style(admin): apply raised card pattern to applications pages"
```

---

## Task 6: Admin — shifts, tasks, checkin, notifications, audit

**Files:**
- Modify: `src/app/(portal)/admin/shifts/page.tsx`
- Modify: `src/app/(portal)/admin/tasks/page.tsx`
- Modify: `src/app/(portal)/admin/checkin/page.tsx`
- Modify: `src/app/(portal)/admin/notifications/page.tsx`
- Modify: `src/app/(portal)/admin/audit/page.tsx`

**Step 1: Read each file**

**Step 2: Apply the pattern to each**

Key notes:
- Shifts: The `ShiftSpreadsheetView` and `ShiftDayPlannerView` are large full-screen planners. Wrap in `<SectionCard noPadding>`. The toolbar/action buttons above it stay outside the card as part of the page header.
- Tasks: If it has a task list/table, wrap in `<SectionCard noPadding>`.
- Checkin: Has a form + presence list. Form → `<SectionCard title="Check In">`, list → `<SectionCard title="Currently On Site" noPadding>`.
- Notifications: Wrap notification list in `<SectionCard noPadding>`.
- Audit: Wrap audit log table in `<SectionCard noPadding>`.

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/admin/shifts/ src/app/\(portal\)/admin/tasks/ src/app/\(portal\)/admin/checkin/ src/app/\(portal\)/admin/notifications/ src/app/\(portal\)/admin/audit/
git commit -m "style(admin): apply raised card pattern to shifts, tasks, checkin, notifications, audit"
```

---

## Task 7: Admin — bikes, caravans, camp-events, calendar, meetings, member-tags

**Files:**
- Modify: `src/app/(portal)/admin/bikes/page.tsx`
- Modify: `src/app/(portal)/admin/caravans/page.tsx`
- Modify: `src/app/(portal)/admin/camp-events/page.tsx`
- Modify: `src/app/(portal)/admin/calendar/page.tsx`
- Modify: `src/app/(portal)/admin/meetings/page.tsx`
- Modify: `src/app/(portal)/admin/member-tags/page.tsx`

**Step 1: Read each file**

**Step 2: Apply the pattern**

- Pages with tables → `<SectionCard noPadding>`
- Pages with forms + lists → separate `<SectionCard>` per section
- Calendar: likely a full-page calendar widget → `<SectionCard noPadding>`
- Meetings: list of meetings → `<SectionCard noPadding>` for the table

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/admin/bikes/ src/app/\(portal\)/admin/caravans/ src/app/\(portal\)/admin/camp-events/ src/app/\(portal\)/admin/calendar/ src/app/\(portal\)/admin/meetings/ src/app/\(portal\)/admin/member-tags/
git commit -m "style(admin): apply raised card pattern to bikes, caravans, camp-events, calendar, meetings, member-tags"
```

---

## Task 8: Admin — payments, dues, budget, scholarships, tickets

**Files:**
- Modify: `src/app/(portal)/admin/payments/page.tsx`
- Modify: `src/app/(portal)/admin/dues/page.tsx`
- Modify: `src/app/(portal)/admin/budget/page.tsx`
- Modify: `src/app/(portal)/admin/scholarships/page.tsx`
- Modify: `src/app/(portal)/admin/tickets/page.tsx`

**Step 1: Read each file**

**Step 2: Apply the pattern**

- Tables → `<SectionCard noPadding>`
- Summary stats/totals sections → `<SectionCard title="Summary">`
- Forms → `<SectionCard title="...">` with the form inside

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/admin/payments/ src/app/\(portal\)/admin/dues/ src/app/\(portal\)/admin/budget/ src/app/\(portal\)/admin/scholarships/ src/app/\(portal\)/admin/tickets/
git commit -m "style(admin): apply raised card pattern to payments, dues, budget, scholarships, tickets"
```

---

## Task 9: Admin — kitchen section

**Files:**
- Modify: `src/app/(portal)/admin/kitchen/page.tsx`
- Modify: `src/app/(portal)/admin/kitchen/menu-planning/page.tsx`
- Modify: `src/app/(portal)/admin/kitchen/briefing/page.tsx`
- Modify: `src/app/(portal)/admin/kitchen/procurement/page.tsx`
- Modify: `src/app/(portal)/admin/kitchen/shifts/page.tsx`
- Modify: `src/app/(portal)/admin/kitchen/inventory/page.tsx`

**Step 1: Read each file**

**Step 2: Apply the pattern**

Each kitchen sub-page likely has a client component doing the heavy lifting. Wrap the main component in `<SectionCard noPadding>` or `<SectionCard>` depending on whether it needs card-body padding.

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/admin/kitchen/
git commit -m "style(admin): apply raised card pattern to kitchen section"
```

---

## Task 10: Admin — headcounts, logistics, sap

**Files:**
- Modify: `src/app/(portal)/admin/headcounts/page.tsx`
- Modify: `src/app/(portal)/admin/headcounts/arrivals/page.tsx`
- Modify: `src/app/(portal)/admin/headcounts/dietary/page.tsx`
- Modify: `src/app/(portal)/admin/headcounts/tshirts/page.tsx`
- Modify: `src/app/(portal)/admin/headcounts/[date]/page.tsx`
- Modify: `src/app/(portal)/admin/logistics/page.tsx`
- Modify: `src/app/(portal)/admin/logistics/unsure-dates/page.tsx`
- Modify: `src/app/(portal)/admin/sap/page.tsx`

**Step 1: Read each file**

**Step 2: Apply the pattern**

These pages are data-heavy tables and grids. Wrap data tables in `<SectionCard noPadding>`. Summary stat blocks in `<SectionCard>`.

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/admin/headcounts/ src/app/\(portal\)/admin/logistics/ src/app/\(portal\)/admin/sap/
git commit -m "style(admin): apply raised card pattern to headcounts, logistics, sap"
```

---

## Task 11: Admin — email, export, reports, drive

**Files:**
- Modify: `src/app/(portal)/admin/email/page.tsx`
- Modify: `src/app/(portal)/admin/email/history/page.tsx`
- Modify: `src/app/(portal)/admin/email/templates/page.tsx`
- Modify: `src/app/(portal)/admin/email/preview/[templateId]/page.tsx`
- Modify: `src/app/(portal)/admin/export/page.tsx`
- Modify: `src/app/(portal)/admin/reports/page.tsx`
- Modify: `src/app/(portal)/admin/reports/readiness/page.tsx`
- Modify: `src/app/(portal)/admin/reports/meals/page.tsx`
- Modify: `src/app/(portal)/admin/drive/page.tsx`

**Step 1: Read each file**

**Step 2: Apply the pattern**

- Email compose form → `<SectionCard title="Compose">`
- Email history table → `<SectionCard noPadding>`
- Export buttons/options → `<SectionCard title="Export Data">`
- Reports: each report section in its own `<SectionCard title="...">`
- Drive file browser → `<SectionCard noPadding>`

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/admin/email/ src/app/\(portal\)/admin/export/ src/app/\(portal\)/admin/reports/ src/app/\(portal\)/admin/drive/
git commit -m "style(admin): apply raised card pattern to email, export, reports, drive"
```

---

## Task 12: Admin — documents, inventory, packing-list, vendors

**Files:**
- Modify: `src/app/(portal)/admin/documents/page.tsx`
- Modify: `src/app/(portal)/admin/documents/[id]/page.tsx`
- Modify: `src/app/(portal)/admin/documents/signatures/page.tsx`
- Modify: `src/app/(portal)/admin/inventory/page.tsx`
- Modify: `src/app/(portal)/admin/inventory/smart-list/page.tsx`
- Modify: `src/app/(portal)/admin/packing-list/page.tsx`
- Modify: `src/app/(portal)/admin/vendors/page.tsx`
- Modify: `src/app/(portal)/admin/vendors/[id]/page.tsx`

**Step 1: Read each file**

**Step 2: Apply the pattern**

- Document list → `<SectionCard noPadding>`
- Document viewer → `<SectionCard noPadding>` (doc viewer is full-bleed)
- Inventory table → `<SectionCard noPadding>`
- Packing list → `<SectionCard>` or `<SectionCard noPadding>` depending on content
- Vendor cards grid → wrap the grid in `<SectionCard>`
- Vendor detail → sections in separate `<SectionCard>`s

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/admin/documents/ src/app/\(portal\)/admin/inventory/ src/app/\(portal\)/admin/packing-list/ src/app/\(portal\)/admin/vendors/
git commit -m "style(admin): apply raised card pattern to documents, inventory, packing-list, vendors"
```

---

## Task 13: Admin — settings section

**Files:**
- Modify: `src/app/(portal)/admin/settings/page.tsx`
- Modify: `src/app/(portal)/admin/settings/theme/page.tsx`
- Modify: `src/app/(portal)/admin/settings/cron/page.tsx`
- Modify: `src/app/(portal)/admin/settings/dates/page.tsx`
- Modify: `src/app/(portal)/admin/settings/discounts/page.tsx`
- Modify: `src/app/(portal)/admin/settings/fees/page.tsx`
- Modify: `src/app/(portal)/admin/settings/integrations/page.tsx`
- Modify: `src/app/(portal)/admin/settings/pricing/page.tsx`
- Modify: `src/app/(portal)/admin/settings/scheduling/page.tsx`
- Modify: `src/app/(portal)/admin/settings/teams/page.tsx`
- Modify: `src/app/(portal)/admin/settings/years/page.tsx`
- Modify: `src/app/(portal)/admin/settings/services/page.tsx`
- Modify: `src/app/(portal)/admin/settings/auth/page.tsx`
- Modify: `src/app/(portal)/admin/settings/google-data/page.tsx`
- Modify: `src/app/(portal)/admin/settings/givebutter-widgets/page.tsx`

**Context:** Settings pages already use `card bg-base-100 shadow` extensively. The main change is normalizing shadow to `shadow-sm` for consistency, and ensuring the page `h1` header sits outside any card.

**Step 1: Read each file**

**Step 2: Apply the pattern**

For each file:
- Change `card bg-base-100 shadow` → `card bg-base-100 shadow-sm`
- Ensure page `h1`/title is outside any card
- If sections lack card wrapping, add `<SectionCard>`

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/admin/settings/
git commit -m "style(admin): normalize card shadows in settings section"
```

---

## Task 14: Admin — shelters, contacts, chat, cms-accounts, contacts-sync, content

**Files:**
- Modify: `src/app/(portal)/admin/shelters/page.tsx`
- Modify: `src/app/(portal)/admin/shelters/map/page.tsx`
- Modify: `src/app/(portal)/admin/contacts/page.tsx`
- Modify: `src/app/(portal)/admin/contacts-sync/page.tsx`
- Modify: `src/app/(portal)/admin/chat/page.tsx`
- Modify: `src/app/(portal)/admin/cms-accounts/page.tsx`
- Modify: `src/app/(portal)/admin/content/emails/page.tsx`

**Step 1: Read each file**

**Step 2: Apply the pattern**

- Shelters map: `<SectionCard noPadding>` for the map canvas
- Contacts list: `<SectionCard noPadding>` for table
- Chat: likely full-bleed chat UI → `<SectionCard noPadding>`
- CMS accounts: list of accounts → `<SectionCard noPadding>`
- Content emails: email template list → wrap sections in `<SectionCard>`

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/admin/shelters/ src/app/\(portal\)/admin/contacts/ src/app/\(portal\)/admin/contacts-sync/ src/app/\(portal\)/admin/chat/ src/app/\(portal\)/admin/cms-accounts/ src/app/\(portal\)/admin/content/
git commit -m "style(admin): apply raised card pattern to shelters, contacts, chat, cms, content"
```

---

## Task 15: Member — profile, documents, shifts, meetings, directory

**Files:**
- Modify: `src/app/(portal)/member/profile/page.tsx`
- Modify: `src/app/(portal)/member/documents/page.tsx`
- Modify: `src/app/(portal)/member/shifts/page.tsx`
- Modify: `src/app/(portal)/member/meetings/page.tsx`
- Modify: `src/app/(portal)/member/directory/page.tsx`
- Modify: `src/app/(portal)/member/directory/[id]/page.tsx`

**Context:** Profile page already uses `card bg-base-100 shadow` — change to `shadow-sm`. Shifts page has a gate lock screen + list — wrap in `<SectionCard>`.

**Step 1: Read each file**

**Step 2: Apply the pattern**

- Profile: normalize `shadow` → `shadow-sm`; the `ProfileForm` renders its own sections — verify they're card-wrapped
- Documents: list of documents to sign → `<SectionCard noPadding>` or `<SectionCard>` per doc
- Shifts: shift list/table → `<SectionCard noPadding>`
- Meetings: meeting list → `<SectionCard noPadding>`
- Directory: member grid → `<SectionCard noPadding>`
- Directory/[id]: profile sections → `<SectionCard title="...">`

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/member/profile/ src/app/\(portal\)/member/documents/ src/app/\(portal\)/member/shifts/ src/app/\(portal\)/member/meetings/ src/app/\(portal\)/member/directory/
git commit -m "style(member): apply raised card pattern to profile, documents, shifts, meetings, directory"
```

---

## Task 16: Member — payments, bikes, referrals, pay-dues, pay-rv-fees

**Files:**
- Modify: `src/app/(portal)/member/payments/page.tsx`
- Modify: `src/app/(portal)/member/bikes/page.tsx`
- Modify: `src/app/(portal)/member/referrals/page.tsx`
- Modify: `src/app/(portal)/member/pay-dues/page.tsx`
- Modify: `src/app/(portal)/member/pay-rv-fees/page.tsx`

**Step 1: Read each file**

**Step 2: Apply the pattern**

- Payments: payment history table → `<SectionCard noPadding>`; balance summary → `<SectionCard title="Balance">`
- Bikes: rental status → `<SectionCard>`
- Referrals: referral stats + link → `<SectionCard>`
- Pay dues: multi-step payment flow — check if steps are in cards; if not wrap each step section
- Pay RV fees: similar to pay-dues

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/member/payments/ src/app/\(portal\)/member/bikes/ src/app/\(portal\)/member/referrals/ src/app/\(portal\)/member/pay-dues/ src/app/\(portal\)/member/pay-rv-fees/
git commit -m "style(member): apply raised card pattern to payments, bikes, referrals, dues pages"
```

---

## Task 17: Member — shelter, checklist, packing, rideshare, playa, summer-camp, chat

**Files:**
- Modify: `src/app/(portal)/member/shelter/page.tsx`
- Modify: `src/app/(portal)/member/checklist/page.tsx`
- Modify: `src/app/(portal)/member/packing/page.tsx`
- Modify: `src/app/(portal)/member/rideshare/page.tsx`
- Modify: `src/app/(portal)/member/playa/page.tsx`
- Modify: `src/app/(portal)/member/summer-camp/page.tsx`
- Modify: `src/app/(portal)/member/chat/page.tsx`

**Step 1: Read each file**

**Step 2: Apply the pattern**

- Shelter: assignment info + map → `<SectionCard>` per section
- Checklist: checklist items → `<SectionCard noPadding>`
- Packing: packing list → `<SectionCard noPadding>`
- Rideshare: posts list + create form → `<SectionCard>` each
- Playa: map/info → `<SectionCard noPadding>`
- Summer camp: info sections → `<SectionCard>`
- Chat: full-bleed chat UI → `<SectionCard noPadding>`

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/member/shelter/ src/app/\(portal\)/member/checklist/ src/app/\(portal\)/member/packing/ src/app/\(portal\)/member/rideshare/ src/app/\(portal\)/member/playa/ src/app/\(portal\)/member/summer-camp/ src/app/\(portal\)/member/chat/
git commit -m "style(member): apply raised card pattern to shelter, checklist, packing, rideshare, playa, chat"
```

---

## Task 18: Member — settings pages

**Files:**
- Modify: `src/app/(portal)/member/settings/page.tsx`
- Modify: `src/app/(portal)/member/settings/preferences/page.tsx`
- Modify: `src/app/(portal)/member/settings/theme/page.tsx`

**Step 1: Read each file**

**Step 2: Apply the pattern**

Settings pages typically have form sections. Wrap each settings section in `<SectionCard title="...">`. Normalize `shadow` → `shadow-sm`.

**Step 3: Verify + commit**

```bash
npx tsc --noEmit 2>&1 | head -20
git add src/app/\(portal\)/member/settings/
git commit -m "style(member): apply raised card pattern to settings pages"
```

---

## Final verification

After all tasks complete:

```bash
# Build check
pnpm run build 2>&1 | tail -20

# Run unit tests
pnpm test 2>&1 | tail -20

# Lint check
npx biome check src/app/\(portal\)/ src/components/ui/section-card.tsx 2>&1 | grep -E "error|warn" | head -20
```

Expected: clean build, passing tests, no new lint errors.
