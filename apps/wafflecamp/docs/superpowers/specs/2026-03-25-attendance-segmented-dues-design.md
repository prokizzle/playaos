# Attendance-Segmented Dues & Engagement Funnel

**Date:** 2026-03-25
**Status:** Approved
**Scope:** Database view update, dues page, dashboard, new engagement funnel page

## Problem

The admin portal shows dues stats using total members as the denominator (e.g., "12/140 paid"). This is misleading because not all 140 members are confirmed attending — only ~45 are. The real question for budget planning is "how many confirmed attendees have paid?" not "how many total members have paid?"

Additionally, 127 of 140 active members have never logged into the portal. There's no visibility into this engagement gap.

## Solution

### 1. Database: Update `member_dues_status` view

Add two columns to the existing `member_dues_status` view via migration:

- `attendance_response` — `TEXT` from `member_camp_years.attendance_response` (`'attending'`, `'not_attending'`, `'undecided'`, or `NULL`). NULL means no camp year row exists; treated as undecided in the UI.
- `has_logged_in` — `BOOLEAN` from `auth.users.last_sign_in_at IS NOT NULL`.

Implementation: LEFT JOIN `member_camp_years` on `user_id` and `year`, LEFT JOIN `auth.users` on `id`.

The view must use `SECURITY DEFINER` for the `auth.users` join since the `auth` schema is not accessible via normal RLS/PostgREST. The existing view already runs as the postgres role, so this is consistent.

No new tables. No new migrations beyond the view update.

### 2. Dues Page: Attendance-segmented stats

**Stat cards:**

The "Base Dues" card changes from `paid/totalMembers` to:
- Primary: `paid/confirmedAttending` (e.g., "12/45")
- Subtitle: `X undecided · Y not attending` in `text-xs text-base-content/60`

Other stat cards (Total Collected, RV/Trailer, Donations) unchanged.

**Unpaid tab:**

- Default: show only confirmed attending members who haven't paid (the actionable list).
- Add a filter toggle above tab content: "Show: Attending only | All members" so admins can widen the view.
- Paid/RV/Donations tabs unchanged.

**Data flow:** Server component fetches `member_dues_status` (which now includes `attendance_response`). Passes to `DuesTabs` client component. Client-side filtering by attendance status.

### 3. Dashboard: Updated alerts

**AdminStats component:**

Update the "Unpaid Members" stat:
- Primary number: unpaid count among confirmed attending
- Subtitle: `of X confirmed attending`

**Alert cards:**

- Existing "unpaid members" card: count only confirmed attending who haven't paid.
- New card: "X members haven't logged in" → links to `/admin/reports/engagement`. Shows when count > 0. Uses `Users` icon with `bg-warning/10`.

### 4. Engagement Funnel Page

**Route:** `/admin/reports/engagement`

**Top section: Funnel visualization**

Four horizontal progress bars in a card, each showing a stage:

| Stage | Source | % of |
|-------|--------|------|
| Total Members | `profiles` count (active members + admins) | 100% |
| Logged In | `has_logged_in = true` | total |
| Confirmed Attending | `attendance_response = 'attending'` | total |
| Paid Dues | `has_paid_base_dues = true` | total |

Each bar uses DaisyUI `progress` element. Percentages are of total members (not previous stage). The funnel narrows visually.

Note: stages are not strictly sequential — a bulk-imported member could be marked attending without logging in.

**Bottom section: Segmented member list**

Tabbed interface (reusing dues tabs pattern) with 4 tabs:

| Tab | Filter | Purpose |
|-----|--------|---------|
| Never Logged In | `has_logged_in = false` | Members who haven't engaged at all |
| Logged In, No RSVP | `has_logged_in = true AND attendance_response IS NULL` | Engaged but haven't confirmed |
| Undecided | `attendance_response = 'undecided'` | Explicitly undecided |
| Not Attending | `attendance_response = 'not_attending'` | Declined |

Each tab shows a searchable list: name, email, member status, last login date. Each row has a "View in Members" link. No inline actions — bulk actions live on their dedicated pages.

**Data source:** Single query to `member_dues_status`. All segmentation client-side.

## Architecture

```
member_dues_status view (updated)
├── profiles (existing join)
├── dues_payments (existing join)
├── member_camp_years (NEW LEFT JOIN → attendance_response)
└── auth.users (NEW LEFT JOIN → has_logged_in)

Consumers:
├── /admin/dues → DuesTabs (filter by attendance_response)
├── /admin/dashboard → AdminStats + alert cards (count by attendance)
└── /admin/reports/engagement → EngagementFunnel + EngagementTabs (NEW)
```

## Files affected

- `supabase/migrations/00XXX_add_attendance_to_dues_view.sql` — view update
- `src/app/(portal)/admin/dues/page.tsx` — compute attending counts
- `src/app/(portal)/admin/dues/dues-tabs.tsx` — add attendance filter toggle on Unpaid tab
- `src/components/dashboard/admin-stats.tsx` — update unpaid stat subtitle
- `src/app/(portal)/admin/dashboard/page.tsx` — query attendance counts, add engagement alert card
- `src/app/(portal)/admin/reports/engagement/page.tsx` — NEW server component
- `src/app/(portal)/admin/reports/engagement/engagement-funnel.tsx` — NEW client component (funnel viz)
- `src/app/(portal)/admin/reports/engagement/engagement-tabs.tsx` — NEW client component (segmented list)
- `src/app/(portal)/admin/reports/engagement/loading.tsx` — NEW skeleton loading

## Out of scope

- Bulk re-send invite action from engagement page (actions live on members page)
- Brevo drip sequences for re-engagement (separate issue)
- Camp year auto-creation for bulk-imported members (separate investigation)
- Changes to member-facing shift/dues pages
