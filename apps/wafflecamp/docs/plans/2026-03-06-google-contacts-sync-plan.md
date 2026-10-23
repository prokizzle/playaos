# Google Contacts Sync — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Sync approved/active member profiles to an admin's Google Contacts with a dedicated `/admin/contacts` page showing sync status, progress, and side-by-side data comparison.

**Architecture:** New `google_contact_sync` DB table tracks per-(admin, member) sync state. Extended `contacts.ts` API layer handles CRUD against Google People API. Server actions power a TanStack Table with server-side pagination/sorting/filtering. Bulk sync updates rows progressively; client polls for real-time progress. Auto-sync hooks fire on member approval.

**Tech Stack:** Supabase (migration + RLS), Drizzle ORM, Google People API, TanStack Table (server mode), TanStack Query, React (DaisyUI components)

**Design doc:** `docs/plans/2026-03-06-google-contacts-sync-design.md`

**Key codebase patterns to follow:**
- Server actions: `withErrorHandling()` + `Result<T>` pattern (see `src/lib/errors/handler.ts`)
- TanStack Table: `useDataTableInstance` hook with manual pagination/sorting (see `src/app/(portal)/admin/members/members-table.tsx`)
- Data fetching: `useQuery` from TanStack Query hitting API routes (see `src/app/(portal)/admin/members/use-members-query.ts`)
- DataTable components: `src/components/data-table/data-table.tsx`, `data-table-pagination.tsx`, `data-table-column-header.tsx`
- Google OAuth tokens: `getGoogleTokens()` + `refreshAccessToken()` from `src/lib/google/tokens.ts` and `src/lib/google/config.ts`
- Cache invalidation: `invalidate.*` from `@/lib/cache`
- Component-action pattern: Components receive actions as props via interfaces

---

## Task 1: Database Migration — `google_contact_sync` Table

**Files:**
- Create: `supabase/migrations/00192_google_contact_sync.sql`

**Step 1: Write the migration**

```sql
-- Google contact sync tracking table
CREATE TABLE google_contact_sync (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  google_resource_name text NOT NULL DEFAULT '',
  synced_at timestamptz,
  sync_status text NOT NULL DEFAULT 'pending'
    CHECK (sync_status IN ('pending', 'synced', 'failed', 'deleted')),
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (admin_user_id, profile_id)
);

ALTER TABLE google_contact_sync ENABLE ROW LEVEL SECURITY;

-- Admins can manage their own sync records
CREATE POLICY "Admins manage own contact sync"
  ON google_contact_sync
  FOR ALL
  TO authenticated
  USING (admin_user_id = auth.uid())
  WITH CHECK (admin_user_id = auth.uid());

-- Indexes for common queries
CREATE INDEX idx_google_contact_sync_admin ON google_contact_sync(admin_user_id);
CREATE INDEX idx_google_contact_sync_status ON google_contact_sync(admin_user_id, sync_status);
```

**Step 2: Apply the migration locally**

Run: `supabase db reset --local` or use the Supabase MCP `apply_migration` tool.
Expected: Table created, RLS enabled, policies applied.

**Step 3: Regenerate types and schema**

Run: `pnpm db:types && pnpm db:pull`
Then apply the post-pull fixes from CLAUDE.md (tsvector, empty string defaults, auth stub).

**Step 4: Commit**

```bash
git add supabase/migrations/00192_google_contact_sync.sql src/types/ src/lib/drizzle/
git commit -m "feat(db): add google_contact_sync table for contact sync tracking"
```

---

## Task 2: Extend Google Contacts API — `contacts.ts`

**Files:**
- Modify: `src/lib/google/contacts.ts`

**Step 1: Add birthday to `ContactInput` and `createContact`**

Update the `ContactInput` interface to include `birthday?: string` (ISO date format `YYYY-MM-DD`).

Update `createContact` to include birthday in the request body:
```typescript
if (contact.birthday) {
  const [year, month, day] = contact.birthday.split("-").map(Number);
  body.birthdays = [{ date: { year, month, day } }];
}
```

**Step 2: Add `PersonResource` phone and birthday fields**

Extend the `PersonResource` interface:
```typescript
interface PersonResource {
  resourceName: string;
  etag?: string;
  names?: Array<{ givenName?: string; familyName?: string }>;
  emailAddresses?: Array<{ value: string }>;
  phoneNumbers?: Array<{ value: string }>;
  birthdays?: Array<{ date?: { year?: number; month?: number; day?: number } }>;
}
```

**Step 3: Add `searchContactByPhone`**

```typescript
export async function searchContactByPhone(accessToken: string, phone: string): Promise<string | null> {
  const params = new URLSearchParams({
    query: phone,
    readMask: "phoneNumbers",
    pageSize: "5",
  });

  const response = await fetch(`https://people.googleapis.com/v1/people:searchContacts?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) return null;

  const data = await response.json();
  // Normalize phone numbers for comparison (strip non-digits)
  const normalizedPhone = phone.replace(/\D/g, "");
  const match = (data.results ?? []).find((r: { person: PersonResource }) =>
    r.person.phoneNumbers?.some((p) => p.value.replace(/\D/g, "") === normalizedPhone),
  );

  return match?.person.resourceName ?? null;
}
```

**Step 4: Add `getContact`**

```typescript
const CONTACT_READ_MASK = "names,emailAddresses,phoneNumbers,birthdays";

export async function getContact(accessToken: string, resourceName: string): Promise<PersonResource | null> {
  const params = new URLSearchParams({ personFields: CONTACT_READ_MASK });
  const response = await fetch(`https://people.googleapis.com/v1/${resourceName}?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) return null;
  return response.json();
}
```

**Step 5: Add `updateContact`**

```typescript
export async function updateContact(
  accessToken: string,
  resourceName: string,
  contact: ContactInput,
  etag: string,
): Promise<void> {
  const body: Record<string, unknown> = {
    etag,
    names: [{ givenName: contact.firstName, familyName: contact.lastName }],
    emailAddresses: [{ value: contact.email, type: "other" }],
  };

  if (contact.phone) {
    body.phoneNumbers = [{ value: contact.phone, type: "mobile" }];
  }

  if (contact.birthday) {
    const [year, month, day] = contact.birthday.split("-").map(Number);
    body.birthdays = [{ date: { year, month, day } }];
  }

  const updateFields = "names,emailAddresses,phoneNumbers,birthdays";
  const params = new URLSearchParams({ updatePersonFields: updateFields });

  const response = await fetch(`https://people.googleapis.com/v1/${resourceName}:updateContact?${params}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to update contact: ${error}`);
  }
}
```

**Step 6: Add `deleteContact`**

```typescript
export async function deleteContact(accessToken: string, resourceName: string): Promise<void> {
  const response = await fetch(`https://people.googleapis.com/v1/${resourceName}:deleteContact`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to delete contact: ${error}`);
  }
}
```

**Step 7: Run lint**

Run: `npx biome check src/lib/google/contacts.ts --write`

**Step 8: Commit**

```bash
git add src/lib/google/contacts.ts
git commit -m "feat(google): add contact update, delete, phone search, and birthday support"
```

---

## Task 3: API Route for Contact Sync Data

**Files:**
- Create: `src/app/api/admin/contacts/route.ts`

This follows the same pattern as `src/app/api/admin/members/` — an API route that the client queries via TanStack Query.

**Step 1: Create the API route**

The route handles GET requests with query params: `limit`, `offset`, `sortBy`, `sortOrder`, `q` (search), `syncStatus`, `profileStatus`.

It queries profiles (approved/active) LEFT JOINed with `google_contact_sync` for the current admin user. Returns paginated results with total count.

Key query logic:
```typescript
// Join profiles LEFT JOIN google_contact_sync on profile_id where admin_user_id = current user
// Filter by profile status IN ('approved', 'active') unless profileStatus specified
// Filter by sync_status if syncStatus param provided
// Search across first_name, last_name, email, phone
// Sort by the requested column
// Return { data: ContactSyncRow[], total: number }
```

Use Drizzle for the query (complex join with aggregation). Reference: `src/lib/drizzle/index.ts` for db instance, schema from `src/lib/drizzle/schema/schema.ts`.

**Step 2: Validate auth in the route**

```typescript
import { createClient } from "@/lib/supabase/server";
// Verify user is admin via profile.role check
```

**Step 3: Run lint and commit**

```bash
npx biome check src/app/api/admin/contacts/route.ts --write
git add src/app/api/admin/contacts/route.ts
git commit -m "feat(api): add paginated contact sync data endpoint"
```

---

## Task 4: Server Actions — Sync, Delete, Detail

**Files:**
- Create: `src/app/(portal)/admin/contacts/actions.ts`

**Step 1: Create `syncSingleContact` action**

This is the core sync unit. Used by both bulk sync and per-row sync button.

```typescript
"use server";

import { withErrorHandling } from "@/lib/errors/handler";
// ... imports

export async function syncSingleContact(profileId: string) {
  return withErrorHandling(async () => {
    const { user } = await requireAuth();
    // 1. Get admin's Google tokens (refresh if needed)
    // 2. Get profile data (firstName, lastName, email, phone, birthday)
    // 3. Check google_contact_sync for existing resourceName
    // 4. If exists: getContact() to verify, updateContact() with current data
    // 5. If not: searchContactByEmail() -> searchContactByPhone() -> createContact()
    // 6. Add to "Waffles & House Members" contact group
    // 7. Upsert google_contact_sync record
    // Return { status: "created" | "updated", resourceName }
  }, { action: "syncSingleContact" });
}
```

**Step 2: Create `syncAllContacts` action**

```typescript
export async function syncAllContacts() {
  return withErrorHandling(async () => {
    const { user } = await requireAuth();
    // 1. Get admin's Google tokens
    // 2. Query all approved/active profiles
    // 3. Find or create contact group
    // 4. Loop through profiles sequentially with ~700ms delay
    //    - Call syncSingleContact logic for each
    //    - Update google_contact_sync row after each (for progress polling)
    //    - Catch per-contact errors, continue to next
    // 5. Return { total, synced, created, updated, failed, errors: [{profileId, name, error}] }
  }, { action: "syncAllContacts" });
}
```

**Step 3: Create `deleteGoogleContact` action**

```typescript
export async function deleteGoogleContact(profileId: string) {
  return withErrorHandling(async () => {
    const { user } = await requireAuth();
    // 1. Look up google_contact_sync record for this admin + profile
    // 2. If no record or no resourceName, throw NotFoundError
    // 3. Call deleteContact(accessToken, resourceName)
    // 4. Update sync record: sync_status = 'deleted', synced_at = now()
  }, { action: "deleteGoogleContact" });
}
```

**Step 4: Create `getGoogleContactDetail` action**

```typescript
export async function getGoogleContactDetail(resourceName: string) {
  return withErrorHandling(async () => {
    const { user } = await requireAuth();
    // 1. Get admin's Google tokens
    // 2. Call getContact(accessToken, resourceName)
    // 3. Return normalized { name, email, phone, birthday } from Google
  }, { action: "getGoogleContactDetail" });
}
```

**Step 5: Create `getUnsyncedCount` action**

```typescript
export async function getUnsyncedCount() {
  return withErrorHandling(async () => {
    const { user } = await requireAuth();
    // Count approved/active profiles NOT IN google_contact_sync for this admin
    // (or where sync_status = 'deleted')
  }, { action: "getUnsyncedCount" });
}
```

**Step 6: Run lint and commit**

```bash
npx biome check src/app/(portal)/admin/contacts/actions.ts --write
git add src/app/(portal)/admin/contacts/actions.ts
git commit -m "feat(contacts): add sync, delete, and detail server actions"
```

---

## Task 5: TanStack Query Hook — `use-contacts-query.ts`

**Files:**
- Create: `src/app/(portal)/admin/contacts/use-contacts-query.ts`

**Step 1: Create the query hook**

Follow the pattern from `src/app/(portal)/admin/members/use-members-query.ts`:

```typescript
"use client";

import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";

export interface ContactSyncQueryParams {
  page: number;
  pageSize: number;
  sortBy: string;
  sortOrder: "asc" | "desc";
  search: string;
  syncStatus: string;   // "all" | "synced" | "not_synced" | "failed" | "deleted"
  profileStatus: string; // "all" | "approved" | "active"
}

export interface ContactSyncRow {
  profileId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  birthday: string | null;
  profileStatus: string;
  syncStatus: string | null;  // null = never synced
  syncedAt: string | null;
  googleResourceName: string | null;
  errorMessage: string | null;
}

interface ContactSyncResponse {
  data: ContactSyncRow[];
  total: number;
}

async function fetchContactSyncData(params: ContactSyncQueryParams): Promise<ContactSyncResponse> {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();

  const searchParams = new URLSearchParams();
  searchParams.set("limit", String(params.pageSize));
  searchParams.set("offset", String(params.page * params.pageSize));
  searchParams.set("sortBy", params.sortBy);
  searchParams.set("sortOrder", params.sortOrder);
  if (params.search) searchParams.set("q", params.search);
  if (params.syncStatus !== "all") searchParams.set("syncStatus", params.syncStatus);
  if (params.profileStatus !== "all") searchParams.set("profileStatus", params.profileStatus);

  const res = await fetch(`/api/admin/contacts?${searchParams}`, {
    headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
  });
  if (!res.ok) throw new Error(`Failed to fetch contacts: ${res.status}`);
  return res.json();
}

export function useContactSyncQuery(params: ContactSyncQueryParams) {
  return useQuery({
    queryKey: ["admin", "contacts", params],
    queryFn: () => fetchContactSyncData(params),
    placeholderData: (prev) => prev,
  });
}
```

**Step 2: Run lint and commit**

```bash
npx biome check src/app/(portal)/admin/contacts/use-contacts-query.ts --write
git add src/app/(portal)/admin/contacts/use-contacts-query.ts
git commit -m "feat(contacts): add TanStack Query hook for contact sync data"
```

---

## Task 6: Contacts Table Component

**Files:**
- Create: `src/app/(portal)/admin/contacts/contacts-table.tsx`

**Step 1: Create the table component**

Follow the pattern from `src/app/(portal)/admin/members/members-table.tsx`:

- Uses `useContactSyncQuery` for data fetching
- Uses `useDataTableInstance` with `manualPagination: true`, `manualSorting: true`
- Renders `DataTable` + `DataTablePagination` from `src/components/data-table/`
- Column definitions use `DataTableColumnHeader` for sortable columns

**Columns:**
```typescript
const columns: ColumnDef<ContactSyncRow>[] = [
  { accessorKey: "name", header: DataTableColumnHeader, cell: `${firstName} ${lastName}` },
  { accessorKey: "email", header: DataTableColumnHeader },
  { accessorKey: "phone", header: DataTableColumnHeader },
  { accessorKey: "birthday", header: DataTableColumnHeader, cell: formatted date },
  { accessorKey: "syncStatus", header: DataTableColumnHeader, cell: badge (synced=success, failed=error, etc) },
  { accessorKey: "syncedAt", header: DataTableColumnHeader, cell: relative time },
  { id: "actions", cell: Sync/Delete buttons },
]
```

**Filters toolbar:**
- Search input (debounced 300ms)
- Sync status select: All, Synced, Not Synced, Failed
- Profile status select: All, Approved, Active
- Clear button when filters active

**Row actions:**
- Sync button: calls `syncSingleContact(profileId)`, invalidates query
- Delete button: calls `deleteGoogleContact(profileId)`, shows confirm dialog first
- Expand button: toggles detail row (Task 8)

**Step 2: Run lint and commit**

```bash
npx biome check src/app/(portal)/admin/contacts/contacts-table.tsx --write
git add src/app/(portal)/admin/contacts/contacts-table.tsx
git commit -m "feat(contacts): add TanStack Table component with filters and row actions"
```

---

## Task 7: Sync Progress Bar and Error List

**Files:**
- Create: `src/app/(portal)/admin/contacts/sync-progress.tsx`

**Step 1: Create the sync progress component**

Single component that handles both progress bar and error list. Rendered inside contacts-table when bulk sync is in progress.

```typescript
interface SyncProgressProps {
  isRunning: boolean;
  total: number;
  processed: number;
  created: number;
  updated: number;
  failed: number;
  errors: Array<{ profileId: string; name: string; error: string }>;
  onRetry: (profileId: string) => void;
  onDismiss: () => void;
}
```

**UI:**
- DaisyUI `progress` element: `<progress className="progress progress-primary" value={processed} max={total} />`
- Text: `Syncing... 12 / 45 contacts (5 created, 7 updated, 0 failed)`
- When complete: success alert with summary
- If errors: collapsible `<details>` with error list, each row has retry button
- Dismiss button to clear results

**Step 2: Run lint and commit**

```bash
npx biome check src/app/(portal)/admin/contacts/sync-progress.tsx --write
git add src/app/(portal)/admin/contacts/sync-progress.tsx
git commit -m "feat(contacts): add sync progress bar and error list components"
```

---

## Task 8: Expandable Row Detail — Side-by-Side Comparison

**Files:**
- Create: `src/app/(portal)/admin/contacts/contact-detail-panel.tsx`

**Step 1: Create the detail panel**

A component rendered when a row is expanded. Fetches Google contact data on mount via `getGoogleContactDetail`.

```typescript
interface ContactDetailPanelProps {
  row: ContactSyncRow;
  actions: { getDetail: (resourceName: string) => Promise<Result<GoogleContactData>> };
}
```

**UI:**
- Two-column layout: "Database" vs "Google Contacts"
- Shows: Name, Email, Phone, Birthday side by side
- Highlights differences in red/yellow
- Loading spinner while fetching from Google
- "Not synced" message if no `googleResourceName`

**Step 2: Run lint and commit**

```bash
npx biome check src/app/(portal)/admin/contacts/contact-detail-panel.tsx --write
git add src/app/(portal)/admin/contacts/contact-detail-panel.tsx
git commit -m "feat(contacts): add expandable row detail with DB vs Google comparison"
```

---

## Task 9: Page Component and Unsynced Banner

**Files:**
- Create: `src/app/(portal)/admin/contacts/page.tsx`

**Step 1: Create the server component page**

```typescript
import type { Metadata } from "next";
import { GOOGLE_CONTACTS_SCOPES } from "@/lib/google/constants";
import { getGrantedScopes } from "@/lib/google/scopes";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { ContactsTable } from "./contacts-table";

export const metadata: Metadata = {
  title: "Google Contacts | Admin",
  description: "Sync member profiles to Google Contacts",
};

export default async function ContactsPage() {
  // 1. Auth check
  // 2. Verify Google Contacts scope is connected
  // 3. If not connected: show connect prompt with link to /admin/settings/integrations
  // 4. Query unsynced count (approved/active profiles not in google_contact_sync)
  // 5. Render ContactsTable with actions props and unsyncedCount
}
```

**Unsynced banner** is rendered inside the page above the table:
```tsx
{unsyncedCount > 0 && (
  <div className="alert alert-warning">
    <Users className="size-5" />
    <span>{unsyncedCount} member(s) haven't been synced to Google Contacts.</span>
    {/* Sync All button triggers bulk sync in the table component */}
  </div>
)}
```

**Step 2: Add nav link**

Add "Contacts" link to the admin sidebar/nav if it doesn't exist. Check `src/app/(portal)/admin/` layout for nav structure.

**Step 3: Run lint and commit**

```bash
npx biome check src/app/(portal)/admin/contacts/ --write
git add src/app/(portal)/admin/contacts/
git commit -m "feat(contacts): add /admin/contacts page with unsynced member banner"
```

---

## Task 10: Auto-Sync on Approval

**Files:**
- Modify: `src/app/(portal)/admin/applications/actions.ts` (the `approveApplication` function)

**Step 1: Add auto-sync after approval**

In the "Side effects after tx commits" section of `approveApplication` (around line 399), add a fire-and-forget contact sync:

```typescript
// Auto-sync to Google Contacts (fire-and-forget)
import { syncSingleContact } from "@/app/(portal)/admin/contacts/actions";

// After the existing side effects (email, push, brevo):
syncSingleContact(txResult.userId).catch((err) => {
  logError(err, { action: "approveApplication.autoSyncContact", extra: { profileId: txResult.userId } });
});
```

This is intentionally fire-and-forget:
- If the admin has no Google tokens, `syncSingleContact` returns an error result (not a throw), so `.catch` handles unexpected errors only
- If it fails, the member shows up in the "unsynced" list on the contacts page

**Step 2: Run lint and commit**

```bash
npx biome check src/app/(portal)/admin/applications/actions.ts --write
git add src/app/(portal)/admin/applications/actions.ts
git commit -m "feat(contacts): auto-sync new member to Google Contacts on approval"
```

---

## Task 11: Integration Test and Final Polish

**Step 1: Manual test checklist**

1. Navigate to `/admin/contacts` — should show connect prompt if Google Contacts not connected
2. Connect Google Contacts via integrations page
3. Return to `/admin/contacts` — should show table with approved/active members
4. Click "Sync All" — progress bar should show, contacts should sync
5. Verify contacts appear in Google Contacts in "Waffles & House Members" group
6. Expand a row — should show side-by-side DB vs Google data
7. Click delete on a contact — should remove from Google and mark as deleted
8. Change a member's name in DB, re-sync — should update in Google
9. Approve a new application — should auto-sync to Google Contacts
10. Filter by sync status, search by name, sort by columns

**Step 2: Run full lint**

Run: `npx biome check src/app/(portal)/admin/contacts/ src/lib/google/contacts.ts src/app/api/admin/contacts/ --write`

**Step 3: Run build**

Run: `pnpm run build`
Expected: No type errors.

**Step 4: Final commit**

```bash
git add -A
git commit -m "feat(contacts): Google Contacts sync page with progress tracking and auto-sync"
```
