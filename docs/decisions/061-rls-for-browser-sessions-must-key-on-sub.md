# 061. RLS reachable from the browser must key on `sub`, not `current_org_id()`

## Status

Accepted — 2026-07-29

## Context

Every Postgres-changes Realtime subscription in the portal was silently delivering
nothing. The immediate cause was an empty `supabase_realtime` publication (PLA-977), but
fixing that alone would not have helped, and finding out why exposed a constraint worth
writing down.

Seven tables are subscribed to by the app — `application_audit_logs`, `applications`,
`checkin_log`, `dues_payments`, `interview_bookings`, `notification_log`, `shift_signups`.
All seven had a SELECT policy gated on `current_org_id()`.

`current_org_id()` reads the `org_id` JWT claim. Per [ADR-020](020-supabase-auth-token-claims.md),
the `custom_access_token_hook` **only injects org claims when the token carries an OAuth
`client_id`** — it returns early otherwise. Per [ADR-024](024-portal-session-org-resolution-by-host.md),
that is deliberate: a direct camp-portal login is session-mode with no `client_id`, and
the portal resolves tenancy from the **request host** instead. It has to: a Supabase user
may hold one profile per org (`profiles_supabase_user_id_org_id_key`), so there is no
single correct `org_id` to put on a session token.

The consequence had gone unnoticed because it is invisible in normal operation:

- Server-rendered portal pages use `dbAdmin`, which bypasses RLS, so these policies never
  fire there.
- `dbRls` callers pass an explicitly constructed token (`buildRlsToken`) that *does*
  carry `org_id`, so they work.
- **Realtime is the one path where the browser's own session token reaches RLS.** There,
  `current_org_id()` is NULL and the policy matches nothing.

An RLS policy keyed on a claim the client does not carry is not permissive — it is a
deny-all. `org_id = current_org_id()` *reads* as org-wide visibility, which is how this
was mis-diagnosed as a privacy leak when first filed.

## Decision

**Any RLS policy that must hold for a browser session keys on `current_supabase_user_id()`
(the `sub` claim), never on `current_org_id()` or `current_profile_id()`.**

`sub` is the only claim present on every Supabase token. Org and profile are derived from
`profiles` rather than read from the token.

Deriving them requires care: **RLS applies inside a policy's subqueries**, so a plain
`SELECT ... FROM profiles` within a policy is itself filtered by `profiles_select` — which
is org-claim-scoped, and therefore empty for exactly the sessions this is meant to serve.
The derivation must run `SECURITY DEFINER`.

`public.current_profile_ids()` is that resolver: it takes no arguments, derives entirely
from the caller's own `sub`, and can only return the caller's own profile ids.

```sql
CREATE POLICY notification_log_select_recipient ON public.notification_log
  FOR SELECT TO authenticated
  USING (user_ids && public.current_profile_ids());
```

**A table is added to the `supabase_realtime` publication only once its SELECT policy
holds for a browser session.** Publishing a table whose policy is org-claim-keyed adds WAL
overhead and delivers nothing.

## Rationale

Fixing the hook to set `org_id` for session tokens was considered and rejected: it
contradicts ADR-024, and there is no unambiguous org for a multi-camp user's session
token. The host is the tenancy signal for browser traffic; the token is not.

Keying on `sub` also composes correctly with the existing OAuth path — those tokens carry
`sub` too, so one policy serves both.

## Consequences

- `notification_log` is published now; its policy was rewritten to be `sub`-keyed (PLA-978).
- The other six subscribed tables **remain unpublished**. Their realtime views —
  admin check-in, payments, application activity — continue to require a manual refresh
  until each policy is converted. That is not a regression; they have never worked.
- `packages/db/src/__tests__/rls-policy-audit.test.ts` recognises `current_profile_ids()`
  as a user-scoped guard, so `sub`-keyed policies pass the audit without an exemption.
- The audit checks policy *shape* statically. It cannot catch a policy that is
  well-shaped but evaluates to deny-all for a real token — the failure mode described
  here. A runtime RLS test against actual JWTs would close that gap and does not exist.

## Related

- [ADR-020: Supabase Auth token claims](020-supabase-auth-token-claims.md)
- [ADR-024: Portal resolves org from host](024-portal-session-org-resolution-by-host.md)
- [ADR-013: Enforce RLS on Drizzle queries](013-drizzle-rls-enforcement.md)
- PLA-977, PLA-978
