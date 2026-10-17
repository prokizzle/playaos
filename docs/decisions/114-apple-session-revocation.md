# ADR-114: Revoke Apple-linked sessions by user ID

**Status**: Accepted
**Date**: 2026-10-17

## Context

The Apple notification contains an Apple subject, not the member's access token. The webhook resolves that subject to a Supabase user ID. Passing that ID to `auth.admin.signOut` is invalid: the SDK expects a logged-in JWT. Its error was logged and ignored, allowing a success response without session cleanup. Supabase Auth's ban operation changes `banned_until`; it does not delete sessions.

## Decision

Attempt the Auth Admin ban first, then call a service-role-only `revoke_apple_user_sessions(uuid)` RPC. The function requires the user to be currently banned and deletes only that user's `auth.sessions`. Existing foreign keys cascade to refresh tokens and MFA authentication claims. Attempt profile/global-account deactivation and API-key revocation even if an earlier operation fails, including the ban. Collect returned errors and rejected promises, finish all independent revocations, then throw an aggregate error so the signed webhook receives a retryable failure. The RPC refuses to delete sessions without a successful/current ban. Repeated delivery is safe.

The RPC is SECURITY DEFINER with an empty search path and schema-qualified references. Revoke execution from PUBLIC, anon and authenticated; grant service_role only. Never expose Auth session rows through PostgREST.

Issued stateless access tokens may remain cryptographically valid until expiry; this change removes durable sessions and refresh capability, not JWT signatures. Existing account/profile authorization remains necessary. No provider endpoint is repointed by this change.

## Evidence

- [Supabase Admin signOut](https://supabase.com/docs/reference/javascript/auth-admin-signout) takes a JWT, confirmed against the installed SDK.
- [Supabase Auth user ban](https://github.com/supabase/auth/blob/master/internal/models/user.go) updates `banned_until`; [global logout](https://github.com/supabase/auth/blob/master/internal/models/sessions.go) deletes the user's sessions.
- A read-only target catalog check confirmed the refresh-token cascade and the migration role's required Auth-table privileges. No production sessions were changed for this audit.

## Alternatives

- Continue calling signOut with a user ID: invalid SDK contract.
- Mint or retrieve a member JWT: the notification does not supply one; fabricating impersonation credentials is unnecessary.
- Ban only: blocks authentication but leaves durable session records.
- Expose the auth schema through REST: unnecessarily broad privilege.

## Validation

Use failing webhook tests for cleanup invocation, errors and order, plus real PostgreSQL tests for session/refresh-token isolation, retries, banned-user precondition and execution grants. Production rollout requires the migration before the Edge Function. The runtime suite requires explicit REQUIRE_RLS_TESTS=1 opt-in and a local database; ordinary unit tests ignore an ambient DATABASE_URL.

## Related

- [Decision index](../../context/decisions/054-apple-session-revocation.md)
- [Authentication and Access Control](../../context/intent/feature-authentication.md)
- [Authentication Provider and Session Model](../../context/decisions/004-authentication.md)
- [ADR-018](018-supabase-auth-account-source.md)
