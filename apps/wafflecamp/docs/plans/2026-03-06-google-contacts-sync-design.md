# Google Contacts Sync — Design

**Date:** 2026-03-06
**Status:** Approved

## Purpose

Sync approved/active member profiles to an admin's Google Contacts with full transparency for Google data access review. Provides a dedicated `/admin/contacts` page showing sync status, progress, and side-by-side DB vs Google data comparison.

## Data Model

### New table: `google_contact_sync`

| Column | Type | Description |
|--------|------|-------------|
| `id` | uuid PK | Default `gen_random_uuid()` |
| `admin_user_id` | uuid FK -> profiles | Admin whose Google account holds the contact |
| `profile_id` | uuid FK -> profiles | Member being synced |
| `google_resource_name` | text | Google People API resource name (`people/c123`) |
| `synced_at` | timestamptz | Last successful sync time |
| `sync_status` | text | `synced`, `failed`, `deleted` |
| `error_message` | text nullable | Last error if failed |
| `created_at` | timestamptz | Default `now()` |

**Unique constraint:** `(admin_user_id, profile_id)` — one sync record per member per admin.

**RLS:** Admin can read/write own rows (`admin_user_id = auth.uid()`).

## API Layer — `src/lib/google/contacts.ts`

### New functions

- `searchContactByPhone(accessToken, phone)` — `people:searchContacts` with phone query, match against `phoneNumbers`
- `getContact(accessToken, resourceName)` — fetch single contact with full read mask (names, emails, phones, birthdays)
- `updateContact(accessToken, resourceName, fields)` — `PATCH` with `updatePersonFields`. Requires `etag` from a prior `GET`.
- `deleteContact(accessToken, resourceName)` — `DELETE` to remove a contact

### Modifications

- `ContactInput` — add `birthday?: string` (ISO date)
- `createContact` — include `birthdays` field in request body

### Matching strategy

1. Search by email first (more reliable)
2. Fall back to phone search
3. Create new contact if neither matches

## Server Actions — `src/app/(portal)/admin/contacts/actions.ts`

### `syncMembersToGoogleContacts()`

1. `requireAuth()` + verify admin role + verify Contacts scope
2. Query approved/active profiles: `firstName`, `lastName`, `email`, `phone`, `birthday`
3. Find or create "Waffles & House Members" contact group
4. For each member:
   - Check `google_contact_sync` for existing `resourceName`
   - If exists: `getContact()` to verify, then `updateContact()` with current DB data
   - If not: search by email, then phone. Found -> update. Not found -> `createContact()`
   - Upsert `google_contact_sync` record with status + timestamp
5. Return `{ synced, created, updated, failed }`

Rate limiting: Sequential processing with delay between Google API calls (~90 req/min).

### `getContactSyncData({ page, pageSize, sortBy, sortOrder, search, statusFilter })`

Paginated query joining profiles with `google_contact_sync`. Returns `{ data: Row[], totalCount }`. Compatible with TanStack Table server-side mode.

### `syncSingleContact(profileId)`

Sync a single member. Same logic as bulk but for one profile.

### `getGoogleContactDetail(resourceName)`

Fetch current Google contact data for side-by-side comparison in expandable row.

### `deleteGoogleContact(profileId)`

Remove from Google via API, mark sync record as `deleted`. Only works for contacts tracked in DB.

## UI — `/admin/contacts`

### Page structure

```
page.tsx (Server Component — auth, scope check, initial data)
  contacts-table.tsx (Client — TanStack Table)
    sync-progress-bar.tsx — progress bar during bulk sync
    sync-error-list.tsx — collapsible list of failures with retry
    unsynced-members-alert.tsx — "X members not synced" banner
    expandable rows — side-by-side DB vs Google data
```

### Table columns

| Column | Sortable | Description |
|--------|----------|-------------|
| Name | yes | `firstName lastName` from DB |
| Email | yes | DB email |
| Phone | yes | DB phone |
| Birthday | yes | DB birthday |
| Google Status | yes | `synced` / `failed` / `not synced` / `deleted` |
| Last Synced | yes | Timestamp from sync record |
| Actions | no | Sync / Delete buttons per row |

### Toolbar

- "Sync All" button — triggers bulk sync
- Status filter dropdown: All, Synced, Not Synced, Failed
- Search — filter by name/email/phone
- Profile status filter: Approved, Active, Both

### Sync progress UI

During bulk sync:
- Progress bar: `X / Y contacts synced`
- Live status per contact: spinning -> checkmark / error icon
- Error summary at end: collapsible list with error messages and per-row retry

Implementation: Action updates `google_contact_sync` rows as it processes. Client polls `getContactSyncData()` on interval during sync to show real-time progress.

### Unsynced members

Banner at top: "5 members haven't been synced to Google Contacts" with "Sync now" button. Query: approved/active profiles with no sync record or status = `deleted`.

### Expandable row detail

Side-by-side comparison:

| Field | Database | Google |
|-------|----------|--------|
| Name | Jane Doe | Jane Doe |
| Email | jane@... | jane@... |
| Phone | 555-1234 | 555-1234 |
| Birthday | 1990-05-15 | May 15, 1990 |

Fetches from Google on-demand when row is expanded (avoids excessive API calls).

## Auto-Sync on Approval/Activation

When a member transitions to approved or active:
- **Trigger:** Existing approval/activation server actions
- **Condition:** Acting admin has Google Contacts scope + valid tokens
- **Behavior:** Fire-and-forget — log errors, don't block approval flow
- **Fallback:** Failed or no-token cases appear in "unsynced" list on contacts page

## Files

| File | Action |
|------|--------|
| `supabase/migrations/XXXXX_google_contact_sync.sql` | Create table + RLS |
| `src/lib/google/contacts.ts` | Add new functions, birthday support |
| `src/app/(portal)/admin/contacts/actions.ts` | Server actions |
| `src/app/(portal)/admin/contacts/page.tsx` | Server component |
| `src/app/(portal)/admin/contacts/contacts-table.tsx` | TanStack Table |
| `src/app/(portal)/admin/contacts/sync-progress-bar.tsx` | Progress bar |
| `src/app/(portal)/admin/contacts/sync-error-list.tsx` | Error display |
| `src/app/(portal)/admin/contacts/unsynced-members-alert.tsx` | Unsynced banner |
| Existing approval/activation actions | Add auto-sync hook |

## Out of Scope

- Scheduled/cron sync
- Bi-directional sync (Google -> DB)
- Sync for non-admin users
- Orphan contact cleanup (contacts in Google not tracked in DB)
