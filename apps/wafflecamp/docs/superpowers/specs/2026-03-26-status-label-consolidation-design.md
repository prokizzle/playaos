# Status Label Consolidation & Human-Readable Badges

**Date:** 2026-03-26
**Status:** Approved
**Scope:** Database migration, contract updates, display label mapping, badge rendering

## Problem

Member statuses (`approved`, `active`, `registered`, `pending`, etc.) are displayed as raw database values throughout the admin portal. These are confusing even to developers:
- `approved` vs `active` — same thing, different code paths created them (8 approved, 140 active in production)
- `registered` — means "created account, hasn't submitted application" but reads as "signed up"
- `pending` — pending what? (answer: admin review of submitted application)
- `rejected` — harsh language for "we said no"

## Solution

### 1. Database: Migrate `approved` → `active`

Consolidate the two identical statuses. Migrate all 8 `approved` profile rows to `active`. Remove `approved` from the profile status constraint.

```sql
UPDATE profiles SET status = 'active' WHERE status = 'approved';

ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_status_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_status_check
  CHECK (status IN (
    'registered', 'pending', 'invite_sent', 'interview_scheduled',
    'interviewed', 'active', 'waitlisted', 'rejected', 'inactive'
  ));
```

Also update `member_dues_status` view WHERE clause: `status IN ('approved', 'active')` → `status = 'active'`.

### 2. Contracts: Remove `approved` from profile state machine

**Profile status state machine** (`src/lib/contracts/profile-status.ts`):
- Remove `approved` from `PROFILE_STATUSES`
- Update `PROFILE_TRANSITIONS`: all transitions that went to `approved` now go to `active`
- Remove `canActivate()` function (checked `approved → active`, no longer needed)
- Simplified transitions:
  - `registered → active | ...` (was `→ approved`)
  - `active → inactive` (was `active → inactive | approved`)
  - `inactive → active` (unchanged)

**Application status state machine** (`src/lib/contracts/application-status.ts`):
- No changes. `approved` remains a valid terminal application status. The application record keeps `approved` — only the profile no longer uses it.

**Application-profile sync** (`src/lib/contracts/application-profile-sync.ts`):
- Remove pair `["approved", "approved"]`
- Keep pair `["approved", "active"]` — approval sets profile directly to `active`

**Contract tests**: Update all 3 test files to match.

### 3. Server actions: Write `active` instead of `approved`

`approveApplication()` in `src/app/(portal)/admin/applications/actions.ts` currently sets `profiles.status = 'approved'`. Change to `'active'`.

Search for any other code that writes `status = 'approved'` to the profiles table and update.

### 4. Display labels: Human-readable badge text

Add a shared `statusLabels` map and `getStatusLabel()` function to `src/app/(portal)/admin/members/member-badges.ts`:

| DB Value | Display Label | Badge Color |
|----------|--------------|-------------|
| `active` | **Member** | green (badge-success) |
| `inactive` | **Inactive** | gray (badge-ghost) |
| `registered` | **Application Started** | gray (badge-ghost) |
| `pending` | **Awaiting Review** | yellow (badge-warning) |
| `invite_sent` | **Interview Invited** | blue (badge-info) |
| `interview_scheduled` | **Interview Booked** | purple (badge-secondary) |
| `interviewed` | **Decision Pending** | indigo (badge-accent) |
| `waitlisted` | **Waitlisted** | orange (badge-warning) |
| `rejected` | **Declined** | red (badge-error) |

**Draft override:** If a person has role `applicant` and their application has a non-null `draft_step`, display "Application Started" regardless of profile status. This is computed at the display layer, not stored in DB.

**Admin edit dropdown:** The status select in the member edit modal shows human-readable labels as option text, with DB values as option values.

### 5. Update badge rendering across the portal

Every place that renders a status badge currently shows the raw DB value (e.g., `{status}`). Change to use `getStatusLabel(status)` for the display text and `statusColors[status]` for the color (already exists).

## Files affected

**Migration:**
- `supabase/migrations/00212_consolidate_approved_active_status.sql`

**Contracts:**
- `src/lib/contracts/profile-status.ts` — remove `approved`, update transitions
- `src/lib/contracts/profile-status.test.ts` — update tests
- `src/lib/contracts/application-profile-sync.ts` — remove `approved/approved` pair
- `src/lib/contracts/application-profile-sync.test.ts` — update tests

**Server actions:**
- `src/app/(portal)/admin/applications/actions.ts` — `approveApplication()` writes `active`

**Display mapping:**
- `src/app/(portal)/admin/members/member-badges.ts` — add `statusLabels`, `getStatusLabel()`

**Badge rendering (use labels instead of raw values):**
- `src/app/(portal)/admin/members/member-card.tsx`
- `src/app/(portal)/admin/members/members-table.tsx`
- `src/app/(portal)/admin/members/[id]/page.tsx`
- `src/app/(portal)/admin/members/member-actions.tsx` — status dropdown labels
- `src/app/(portal)/admin/members/page.tsx` — STATUSES array
- `src/app/(portal)/admin/dues/dues-tabs.tsx` — member_status badge
- `src/app/(portal)/admin/reports/engagement/engagement-tabs.tsx` — member_status badge
- `src/app/(portal)/admin/applications/application-table.tsx` — status badges
- `src/app/(portal)/admin/applications/[id]/page.tsx` — status badge

**Views:**
- Update `member_dues_status` view WHERE clause (new migration or update 00211)

### 6. Sidebar nav: Add engagement funnel link

The engagement funnel page (`/admin/reports/engagement`) is currently only reachable via dashboard alert card → click, or Reports page → card click. Add it as a direct sub-item under "Reports" in the admin sidebar nav (`src/components/admin-nav.tsx`) so it's one click away.

## Files affected (additional)

- `src/components/admin-nav.tsx` — add engagement sub-link under Reports section

## Out of scope

- Renaming other DB values beyond `approved` → `active`
- Member-facing pages (admin display only for now)
- Action-oriented admin triage labels (future WAFW issue)
- Draft override for applications table (needs `draft_step` joined — separate enhancement)
