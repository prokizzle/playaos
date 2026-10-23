# Query Builders Design

**Date:** 2026-01-24
**Status:** Approved
**Scope:** Read-only query helpers for profiles table

---

## Problem Statement

Similar query patterns are repeated across action files:
- 17+ profile queries in `src/app/`
- Same `.select()` field strings duplicated
- Schema changes require updating queries in multiple places

**Goal:** Extract common read queries into reusable helpers.

---

## Design

### File Structure

```
lib/queries/
├── index.ts          # Re-exports
└── profiles.ts       # Profile query helpers
```

### Profile Queries (`lib/queries/profiles.ts`)

```typescript
import { SupabaseClient } from "@supabase/supabase-js";
import { Database } from "@/types/database";

type Client = SupabaseClient<Database>;

// Common field sets
export const PROFILE_FIELDS = {
  summary: "id, name, email, role, status",
  forEmail: "id, name, email",
  forAuth: "id, role, status",
  full: "*",
} as const;

export async function getProfileById(
  supabase: Client,
  id: string,
  fields: string = PROFILE_FIELDS.summary
) {
  return supabase.from("profiles").select(fields).eq("id", id).single();
}

export async function getProfileByEmail(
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

export async function listProfiles(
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

### Barrel Export (`lib/queries/index.ts`)

```typescript
export * from "./profiles";
```

---

## Migration Pattern

### Before

```typescript
const { data: profile } = await supabase
  .from("profiles")
  .select("id, name, email, role, status")
  .eq("id", userId)
  .single();
```

### After

```typescript
import { getProfileById } from "@/lib/queries";

const { data: profile } = await getProfileById(supabase, userId);
```

### With Custom Fields

```typescript
import { getProfileById, PROFILE_FIELDS } from "@/lib/queries";

const { data: profile } = await getProfileById(supabase, userId, PROFILE_FIELDS.forAuth);
```

---

## Scope

**What to migrate:**
- `getProfileById` patterns (8+ occurrences)
- `getProfileByEmail` patterns (2 occurrences)
- Admin member list query

**What NOT to migrate:**
- Mutations (updates/inserts) - too varied
- Complex joins - keep as-is
- One-off queries with unique fields

**Pilot files:**
1. `admin/applications/actions.ts` (4 profile queries)
2. `apply/actions.ts` (6 profile queries)

---

## Benefits

- **DRY:** Field strings defined once
- **Type safety:** Helpers are typed with Database types
- **Flexibility:** Custom fields still supported via parameter
- **Incremental:** Can migrate file-by-file

---

## CLAUDE.md Updates

```markdown
## Query Helpers
- Use `getProfileById()`, `getProfileByEmail()`, `listProfiles()` from `@/lib/queries`
- Pass supabase client as first param (works with regular and service clients)
- Use `PROFILE_FIELDS.*` constants for common field sets
```
