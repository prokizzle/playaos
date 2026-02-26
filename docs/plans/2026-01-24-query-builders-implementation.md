# Query Builders Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Create reusable profile query helpers to reduce code duplication across action files.

**Architecture:** Create a `lib/queries/` module with typed helper functions that wrap common Supabase queries. Helpers accept the supabase client as first param to work with both regular and service clients. Migrate 2 high-value action files as proof of concept.

**Tech Stack:** Supabase client, TypeScript, Database types from `@/types/database`

---

## Task 1: Create Query Helpers Module

**Files:**
- Create: `src/lib/queries/profiles.ts`
- Create: `src/lib/queries/index.ts`

**Step 1: Create the profiles query module**

Create `src/lib/queries/profiles.ts`:

```typescript
import { SupabaseClient } from "@supabase/supabase-js";
import { Database } from "@/types/database";

type Client = SupabaseClient<Database>;

/** Common field sets for profile queries */
export const PROFILE_FIELDS = {
  summary: "id, name, email, role, status",
  forEmail: "id, name, email",
  forAuth: "id, role, status",
  full: "*",
} as const;

/**
 * Get a profile by user ID.
 * Returns the Supabase query result - caller handles data/error.
 */
export function getProfileById(
  supabase: Client,
  id: string,
  fields: string = PROFILE_FIELDS.summary
) {
  return supabase.from("profiles").select(fields).eq("id", id).single();
}

/**
 * Get a profile by email address.
 * Returns the Supabase query result - caller handles data/error.
 */
export function getProfileByEmail(
  supabase: Client,
  email: string,
  fields: string = PROFILE_FIELDS.summary
) {
  return supabase.from("profiles").select(fields).eq("email", email).single();
}

type ProfileFilters = {
  role?: "applicant" | "member" | "admin";
  status?: string;
  isAttendingThisYear?: boolean;
};

/**
 * List profiles with optional filters.
 * Returns the Supabase query builder - caller can add .order(), .limit(), etc.
 */
export function listProfiles(
  supabase: Client,
  filters: ProfileFilters = {},
  fields: string = PROFILE_FIELDS.summary
) {
  let query = supabase.from("profiles").select(fields);

  if (filters.role) {
    query = query.eq("role", filters.role);
  }
  if (filters.status) {
    query = query.eq("status", filters.status);
  }
  if (filters.isAttendingThisYear !== undefined) {
    query = query.eq("is_attending_this_year", filters.isAttendingThisYear);
  }

  return query;
}
```

**Step 2: Create barrel export**

Create `src/lib/queries/index.ts`:

```typescript
export * from "./profiles";
```

**Step 3: Verify no TypeScript errors**

Run: `pnpm tsc --noEmit`
Expected: No errors

**Step 4: Commit**

```bash
git add src/lib/queries/
git commit -m "feat: add profile query helpers"
```

---

## Task 2: Migrate Admin Applications Actions

**Files:**
- Modify: `src/app/(portal)/admin/applications/actions.ts`

**Context:** This file has 4 profile queries that can use the new helpers.

**Step 1: Add import**

At the top of the file, add:
```typescript
import { getProfileById, PROFILE_FIELDS } from "@/lib/queries";
```

**Step 2: Migrate sendInterviewInvite profile lookup**

Find in `sendInterviewInvite` function (around line 68):
```typescript
await supabase.from("profiles").update({ status: "invite_sent" }).eq("id", application.user_id);
```
This is a mutation - do NOT change it.

**Step 3: Migrate approveApplication profile lookup**

Find in `approveApplication` function (around line 110):
```typescript
await supabase.from("profiles").update({ status: "approved", role: "member" }).eq("id", application.user_id);
```
This is a mutation - do NOT change it.

**Step 4: Migrate addInterviewNote admin lookup**

Find in `addInterviewNote` function (around line 169):
```typescript
const { data: admin } = await supabase.from("profiles").select("id, name").eq("id", user.id).single();
```
Replace with:
```typescript
const { data: admin } = await getProfileById(supabase, user.id, "id, name");
```

**Step 5: Verify no TypeScript errors**

Run: `pnpm tsc --noEmit`
Expected: No errors

**Step 6: Run tests**

Run: `pnpm test`
Expected: All tests pass

**Step 7: Commit**

```bash
git add src/app/\(portal\)/admin/applications/actions.ts
git commit -m "refactor: use query helpers in admin applications actions"
```

---

## Task 3: Migrate Admin Email Actions

**Files:**
- Modify: `src/app/(portal)/admin/email/actions.ts`

**Context:** This file has profile queries for recipient lookup and admin verification.

**Step 1: Add import**

At the top of the file, add:
```typescript
import { getProfileById, listProfiles, PROFILE_FIELDS } from "@/lib/queries";
```

**Step 2: Migrate getEmailRecipients list query**

Find in `getEmailRecipients` function (around line 18):
```typescript
let query = supabase.from("profiles").select("id, name, email");
```

Replace the query building logic with:
```typescript
let query = listProfiles(supabase, {}, PROFILE_FIELDS.forEmail);
```

Note: Keep the subsequent filter logic that adds conditions based on `filters` parameter.

**Step 3: Migrate sendBulkEmail admin lookup**

Find in `sendBulkEmail` function (around line 50):
```typescript
const { data: admin } = await supabase.from("profiles").select("id").eq("id", user.id).single();
```
Replace with:
```typescript
const { data: admin } = await getProfileById(supabase, user.id, "id");
```

**Step 4: Verify no TypeScript errors**

Run: `pnpm tsc --noEmit`
Expected: No errors

**Step 5: Run tests**

Run: `pnpm test`
Expected: All tests pass

**Step 6: Commit**

```bash
git add src/app/\(portal\)/admin/email/actions.ts
git commit -m "refactor: use query helpers in admin email actions"
```

---

## Task 4: Update CLAUDE.md

**Files:**
- Modify: `CLAUDE.md`

**Step 1: Add query helpers section**

After the "Cache Invalidation" section, add:

```markdown
## Query Helpers
- Use `getProfileById()`, `getProfileByEmail()`, `listProfiles()` from `@/lib/queries`
- Pass supabase client as first param (works with regular and service clients)
- Use `PROFILE_FIELDS.*` constants for common field sets: `summary`, `forEmail`, `forAuth`, `full`
```

**Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: add query helpers section to CLAUDE.md"
```

---

## Task 5: Final Verification

**Step 1: Run full test suite**

Run: `pnpm test`
Expected: All tests pass

**Step 2: Run TypeScript check**

Run: `pnpm tsc --noEmit`
Expected: No errors

**Step 3: Run build**

Run: `pnpm build`
Expected: Build succeeds
