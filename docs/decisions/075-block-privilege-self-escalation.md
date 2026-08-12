# 075. Block privilege self-escalation on `profiles`

**Status:** Accepted

**Date:** 2026-08-11

**Linear:** [PLA-1058](https://linear.app/feelingmindful/issue/PLA-1058)

## Context

`profiles_update` RLS constrains **which row** a caller may update (`org_id` +
`supabase_user_id`), not **which columns**. With table- and column-level `UPDATE`
granted to `authenticated`, a member holding the publishable key could:

```http
PATCH /rest/v1/profiles?id=eq.<own-uuid>
{"role":"admin","is_developer":true,"admin_roles":["super_admin"]}
```

Admin helpers that read the live `profiles` row then treat the caller as admin on
the next statement — no token refresh. Server-action admin gates (PLA-1057 /
PLA-1070) do not close this path; the attacker never needs an admin action.

Parity: waffles-admin #582 (`e751a2de`).

## Decision

1. **Load-bearing control:** a `BEFORE UPDATE` trigger
   `profiles_prevent_privilege_self_escalation` calling
   `prevent_privilege_self_escalation()`. For sessions where `auth.role()` is
   `authenticated` or `anon`, reject any change to `role`, `admin_roles`,
   `is_developer`, `status`, or `id` (`IS DISTINCT FROM` so unchanged no-op
   rewrites remain allowed). `service_role` / `postgres` / other roles pass
   through — all legitimate privilege writers use `dbAdmin`.

2. **Second layer:** `REVOKE UPDATE (role, admin_roles, is_developer, status, id)
   ON public.profiles FROM authenticated, anon`. Kept for clearer early errors;
   **not** sufficient alone (a later blanket `GRANT UPDATE ON profiles TO
   authenticated` silently restores column grants).

## Alternatives considered

- **RLS `WITH CHECK` alone** — cannot reference `OLD`, so "column unchanged" is
  not expressible.
- **Column REVOKE only** — defeated by any later table-level `GRANT UPDATE`.
- **Application-only checks** — PostgREST bypasses them.

## Consequences

- Member self-edits of non-privilege columns (name, phone, prefs, …) still work
  under `profiles_update`.
- Admin/member privilege changes must continue through `dbAdmin` (or another
  non-end-user role).
- Runtime suite: `packages/db/src/__tests__/rls-privilege-escalation.integration.test.ts`
  (included in `pnpm test:rls`).

## Related

- [ADR-002](002-supabase-rls-auth.md), [ADR-013](013-drizzle-rls-enforcement.md),
  [ADR-061](061-rls-for-browser-sessions-must-key-on-sub.md)
- Complementary (not substitutes): PLA-1057 admin action gates, PLA-1070 ADR for
  server-action authorization
