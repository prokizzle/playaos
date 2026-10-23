# Important Dates: Member Visibility & Dedicated Page

**Date:** 2026-03-02
**Issue:** [WAFW-121](https://linear.app/feelingmindful/issue/WAFW-121)

## Problem

Two pieces of Userback feedback from Rowan Carter:

1. Admins need per-date control over which dates are visible to members (not all dates should be public)
2. Members see only a single "Up Next" date on the dashboard with no description — they want a full list with descriptions and a dedicated page

## Design

### Data Model

Add one nullable column to `important_dates`:

```sql
ALTER TABLE important_dates ADD COLUMN end_date date;
```

- `date` = event date or range start
- `end_date = null` → single-day event
- `end_date` set → range (e.g. ticket sale window "Mar 4 – Mar 10")

**Bucketing logic** (computed in JS after a single query):

| Section | Condition |
|---------|-----------|
| Active | `date <= today` AND `(end_date IS NULL ? date = today : end_date >= today)` |
| Upcoming | `date > today` |
| Past | single-day: `date < today`; range: `end_date < today` |

`is_visible` is already in the schema and RLS policy — no changes needed. It serves as the member-visibility flag.

### Admin UI (`/admin/settings/dates`)

- **Add form**: gains optional "End Date" field next to Date
- **Table**: adds `is_visible` inline toggle (fires `updateImportantDate`) and End Date column
- Date display: ranges show as "Mar 4 – Mar 10"
- No separate edit form — delete-and-recreate for title/date changes (YAGNI)

### Member Page (`/member/important-dates`)

New server component page with three sections:

1. **Active** — highlighted (colored left border or `badge-success`), shows date range if applicable, description below title
2. **Upcoming** — standard list, ascending by `date`, description shown
3. **Past** — `<details>` collapsed by default, muted styling (`opacity-60`), label "Past Dates (N)"

Single query: all `is_visible = true` dates for the year, split into three arrays in JS.

### Dashboard Card

"Up Next" card gets a "View all →" link to `/member/important-dates` (only rendered if dates exist).

### Navigation

New member sidebar entry: "Important Dates" with a calendar icon.

## Files Changed

| File | Change |
|------|--------|
| `supabase/migrations/00XXX_add_important_dates_end_date.sql` | Add `end_date date` column |
| `src/types/database.ts` + `database.types.ts` | Regenerate |
| `src/lib/drizzle/schema/schema.ts` | Add `endDate` field |
| `src/app/(portal)/admin/settings/dates/page.tsx` | End date field, visibility toggle, end date column |
| `src/app/(portal)/admin/settings/dates/actions.ts` | Handle `end_date` + `is_visible` in create/update |
| `src/app/(portal)/member/important-dates/page.tsx` | New 3-section page |
| `src/app/(portal)/member/dashboard/page.tsx` | "View all →" link on Up Next card |
| Member nav component | Add "Important Dates" entry |
| `src/lib/cache/invalidate.ts` | Ensure member dates cache key exists |
