# 048. Platform-staff role for cross-camp moderation

**Status:** Accepted

**Date:** 2026-07-02

## Context

Marketplace moderation (PLA-869) is a **cross-camp** function: the public marketplace spans all orgs, and a flagged listing must be reviewable by PlayaOS operators, not by the camp that happens to own it. The platform app's existing authorization has exactly two gates:

- `requirePlatformUser()` — any authenticated platform session (a camp owner/admin logged into `app.playaos.app`).
- `requireOrgAccess(orgId, userId)` — owner or active admin **of a specific org**.

Neither fits: `requirePlatformUser` is too broad (any camp admin could moderate the global marketplace), and `requireOrgAccess` is org-scoped (there is no org for a cross-camp surface). There was no notion of "PlayaOS internal staff."

## Decision

Introduce a minimal **allowlist table** as the platform-staff gate:

```sql
create table public.platform_staff (
  supabase_user_id uuid primary key,
  note text,
  created_at timestamptz not null default now()
);
alter table public.platform_staff enable row level security; -- no policies: server-only
```

- Membership is by **Supabase auth user id** (global, not per-org profile), because staff identity is a platform-level fact, not a camp membership.
- **RLS enabled with no policies** → no client role can read or write it; only the privileged server client (which bypasses RLS) touches it.
- Seeded **manually** (insert the operator's `auth.users.id`) — there is no self-service staff management, which is appropriate for a small, high-trust set.
- `requirePlatformStaff()` (`apps/platform/src/lib/platform-auth.ts`) = `requirePlatformUser()` then `isPlatformStaff(user.id)`; a non-staff (but authenticated) user gets `notFound()` so the route's existence isn't revealed.

## Consequences

- **+** Zero new dependencies, one tiny table, and a clear fail-closed gate (empty allowlist = nobody has access). Reuses the existing Supabase session.
- **+** Decoupled from the per-org role model, so cross-camp operator surfaces (moderation now; more later) share one gate.
- **−** No UI for managing staff — adding/removing an operator is a manual SQL insert/delete. Acceptable at current scale; a management surface can come later without changing the gate's contract.
- **−** Membership is coarse (staff or not) — no granular per-surface permissions. Revisit if operator roles diverge.
- The gate lives in `platform-auth.ts` alongside the org gates; new cross-camp platform-staff surfaces should call `requirePlatformStaff()`.
