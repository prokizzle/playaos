# Account Management & Members Page Redesign

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Split the cluttered Members page into focused pages and add account linking/merging, profile promotion, and duplicate detection for returning members who log in with different emails.

**Architecture:** New `/admin/accounts` page with 3 tabs (Duplicates, Needs Attention, Orphans). Merge wizard transfers Supabase auth identities between accounts. Members page filtered to active/approved/inactive members only. Existing Applications page unchanged.

**Tech Stack:** Next.js Server Components + Client Components, Supabase Auth Admin API, DaisyUI, React Query, TanStack Table

---

## Problem Statement

Returning members log in with emails different from what was imported/seeded, creating duplicate profiles. The system has no way to:
1. Detect duplicate profiles
2. Link/merge accounts (transfer auth identities)
3. Promote profiles to active status without the full application flow
4. Clean up orphaned "New User" profiles from seed imports

### Real Examples from Production

| Person | Original Profile | Duplicate Profile | Issue |
|--------|-----------------|-------------------|-------|
| Logan Sato | `logan.sato@example.com` (active/member) | `logansato@example.com` (registered/applicant, Google OAuth) | Different email, same person |
| Paul Novak | None (never seeded) | `paul.novak@example.com` (registered/admin) + `paul@novak.example` (registered/applicant) | Admin can't access dashboard, created 2 accounts |
| Karen Mills | None | `karen.mills@example.com` (registered/applicant) | Needs promotion to active, no seeded original |
| Tom Shaw | `hello@shaw.example` ("New User", registered) | None | Seeded but name never updated |

### Root Cause

- `handle_new_user()` trigger creates a profile with "New User" name when `raw_user_meta_data` is empty
- Profile ID = auth user ID (1:1 relationship), email is snapshot at creation
- No account linking or email merge functionality exists
- Members page shows all profiles regardless of status, making it hard to find real members

---

## Design

### 1. Navigation Restructure

Current sidebar "Members" section:
```
Members (section)
  Applications
  Members
  Member Tags
```

Proposed:
```
Members (section)
  Applications      (unchanged)
  Members           (simplified - active/approved/inactive only)
  Accounts          (NEW - duplicates, linking, promotion, cleanup)
  Member Tags       (unchanged)
```

Accounts page uses `UserCog` or `Link` icon from Lucide in the sidebar.

### 2. Accounts Page (`/admin/accounts`)

**Header:** "Account Management" with subtitle "Resolve duplicates, link accounts, and manage profile status"

**Three DaisyUI tabs:**

#### Tab 1: Duplicates (default)

Auto-detected potential duplicate profiles, grouped by match confidence.

**Detection logic (server-side query):**
- **High confidence:** Same first+last name (case-insensitive) with different emails, both have profiles
- **Medium confidence:** Same last name + similar first name (Levenshtein), or same email domain + same last name
- **Low confidence:** Same phone number with different names

**Display:** Grouped cards, each showing potential duplicates side-by-side:
- Name, email, status, role, auth provider, last login, created date
- "Merge Accounts" button opens Link & Merge wizard
- "Dismiss" button marks pair as reviewed (stored in a `dismissed_duplicates` table or JSON column)
- Badge count on tab shows unresolved duplicates

#### Tab 2: Needs Attention

Profiles needing admin intervention (not duplicates, but stuck in wrong state).

**Auto-detected conditions:**
- Registered profiles with role=admin (admin who can't access dashboard)
- Registered profiles with role=member (imported but never completed onboarding)
- "New User" name profiles that have signed in (trigger didn't get real name)

**Table columns:** Name, Email, Role, Status, Provider, Last Sign-in, Created, Actions

**Row actions:**
- Promote to Active (sets status=active, creates member_camp_years)
- Edit Profile (opens AdminProfileEditor)
- Delete (with confirmation)

**Bulk actions via checkbox selection:**
- Bulk Promote (promote all selected to active)
- Bulk Delete (delete all selected)

#### Tab 3: Orphans

Profiles where `first_name='New' AND last_name='User' AND last_sign_in_at IS NULL` - seeded accounts nobody claimed.

**Table columns:** Email, Provider, Created, Actions

**Row actions:** Delete, Send Invite
**Bulk actions:** Bulk Delete, Bulk Invite

### 3. Link & Merge Wizard

3-step DaisyUI modal dialog triggered from Duplicates tab.

#### Step 1: Select Primary Account

Side-by-side comparison with radio buttons. Shows for each profile:
- Name, email, status, role, auth provider, last login
- Has application (yes/no), camp years count, shift signups count

**Auto-recommendation:** Profile with more associated data (camp years, shifts, payments) and/or active status gets recommended as primary.

#### Step 2: Review Merge Plan

Summary of what will happen:
- Transfer auth identities (OAuth, email) from duplicate to primary
- What data gets deleted (empty draft applications, empty profiles)
- What data gets transferred (if duplicate has meaningful data)
- Warning: "This action cannot be undone"

#### Step 3: Result

Confirmation of completed actions. Shows which sign-in methods are now available on the merged account.

#### Merge Backend Logic

Server action (`mergeAccounts`):
1. Get both auth users via `supabase.auth.admin.getUserById()`
2. Extract identities from duplicate user
3. Link identity to primary user (Supabase admin API or GoTrue admin endpoint)
4. Delete duplicate's related data (draft applications, empty camp years)
5. Delete duplicate auth user via `supabase.auth.admin.deleteUser()` (cascades to profile)
6. Log merge in audit table (`account_merges`: primary_id, merged_id, merged_email, merged_at, merged_by)
7. Invalidate caches (profiles, applications)

### 4. Promote Action

#### Single Promote

Confirmation dialog showing:
- Profile name, email, current status/role
- What will happen: set status=active, create camp year, keep role (unless applicant -> member)
- Optional: send welcome email checkbox

#### Bulk Promote

Summary dialog listing all selected profiles with same actions applied to each.

#### Promote Backend Logic

Server action (`promoteToActive`):
1. Update `profiles.status` to `active`
2. If role is `applicant`, update to `member`
3. Upsert `member_camp_years` record for current year
4. If application exists in `draft` status, update to `approved`
5. Optionally send welcome/approval email
6. Sync to Resend contacts (identify)
7. Invalidate caches

### 5. Members Page Simplification

**Filter change:** Members table query restricted to:
- `status IN ('active', 'approved', 'inactive')`
- `role IN ('admin', 'member')`

**What stays on Members page:**
- Members table (filtered)
- Add Member form
- CSV Import modal
- Invite banner
- Export button

**What moves to Accounts page:**
- Registered/stuck profiles -> Needs Attention tab
- "New User" orphans -> Orphans tab
- Applicant profiles already handled by Applications page

---

## Database Changes

### New table: `account_merge_logs`

```sql
CREATE TABLE account_merge_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  primary_profile_id uuid NOT NULL REFERENCES profiles(id),
  merged_profile_email text NOT NULL,
  merged_auth_provider text,
  merged_by uuid NOT NULL REFERENCES profiles(id),
  merged_at timestamptz NOT NULL DEFAULT now(),
  details jsonb DEFAULT '{}'
);
```

### New table: `dismissed_duplicates`

```sql
CREATE TABLE dismissed_duplicates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id_a uuid NOT NULL,
  profile_id_b uuid NOT NULL,
  dismissed_by uuid NOT NULL REFERENCES profiles(id),
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(profile_id_a, profile_id_b)
);
```

No FK on profile_id_a/b since one profile may be deleted after merge.

---

## UX Guidelines Applied

- **Data-dense dashboard pattern:** Side-by-side comparison cards with row highlighting
- **Bulk actions:** Multi-select + action bar for batch operations (promote, delete)
- **Responsive tables:** `overflow-x-auto` wrapper for mobile
- **Touch targets:** Minimum 44x44px for all action buttons
- **Loading states:** Skeleton screens during data fetch
- **Error feedback:** Clear error messages near the action that failed
- **Keyboard navigation:** Tab order matches visual order, visible focus rings
- **Transitions:** 150-300ms for micro-interactions (tab switches, modal open/close)

---

## Out of Scope

- Self-service account linking by members (future consideration)
- Automatic merge without admin review
- Email change requests by members
- Changes to the Applications page
