# ADR-002: Supabase RLS + JWT Claims for Authorization

**Status**: Accepted
**Date**: 2025-01-10
**Context**: Need authorization that works for both web (Next.js server components) and mobile (REST API) without duplicating logic.

## Decision

Authorization is enforced at two layers:

### Layer 1: Row Level Security (RLS) in PostgreSQL

Every table has RLS policies that check the user's role from JWT claims:

```sql
-- Example: Members can only read their own profile
CREATE POLICY "Members read own profile"
  ON profiles FOR SELECT
  USING (auth.uid() = id);

-- Example: Admins can read all profiles
CREATE POLICY "Admins read all profiles"
  ON profiles FOR SELECT
  USING (get_user_role() IN ('admin', 'super_admin'));
```

### Layer 2: Custom JWT Claims Hook

A Supabase Auth hook (`custom_access_token_hook`) injects `user_role` and `user_status` into JWT tokens at sign-in. This enables:

- Middleware role checks without DB queries
- RLS policies using `get_user_role()` (reads from JWT, not profiles table)
- Faster API route authorization

### Layer 3: Application-level checks

Server actions use `requireAuth()` for explicit role gating:

```typescript
const { userId, role } = await requireAuth();
if (role !== "admin" && role !== "super_admin") {
  throw new AuthError("Admin access required");
}
```

## Role Hierarchy

```
super_admin > admin > member > applicant
```

## Client Types

| Client | When to Use |
|--------|-------------|
| `createClient()` | Server components, server actions — respects RLS for current user |
| `createServiceClient()` | Cron jobs, webhooks, admin operations — bypasses RLS |

## Consequences

**Positive**:
- Authorization enforced at DB level — can't bypass via application bugs
- Same policies work for web and mobile clients
- JWT claims avoid N+1 role lookups
- Service client available for system operations (crons, webhooks)

**Negative**:
- Role changes take up to 1 hour (until JWT refreshes)
- RLS policies are in SQL migrations — harder to review than application code
- Service client must be used carefully — bypasses all security

## Files

- `supabase/migrations/` — RLS policies per table
- `src/lib/supabase/server.ts` — `createClient()`, `createServiceClient()`
- `src/lib/supabase/middleware.ts` — JWT-based route protection
- `src/lib/errors/helpers.ts` — `requireAuth()`
