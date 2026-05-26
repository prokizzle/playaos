# ADR-023: Supabase org header forwarding

**Status**: Accepted
**Date**: 2026-05-26
**Context**: Root `src/proxy.ts` now protects org-host traffic with Supabase Auth while extracted API handlers require an explicit org context header. The proxy is the trust boundary for browser requests; client-supplied org headers must not pass through as authoritative context.

## Decision

For protected org-host routes, `src/proxy.ts` deletes any incoming `x-playaos-org-id` header in `orgHostRequestHeaders()`. After `hasVerifiedSupabaseSession()` verifies the Supabase session, it forwards `x-playaos-org-id` only from trusted Supabase `app_metadata.org_id`.

The proxy does not read org context from `user_metadata` because that metadata is user-writable. If a protected org-host request has a valid Supabase user but no trusted org id, the proxy treats it as unauthenticated and redirects to login instead of forwarding a request without org context.

## Rationale

`getAuthenticatedUser()` compares the forwarded org header with verified token claims, but the proxy should still strip untrusted request headers before they reach application code. Keeping the forwarded header sourced from `app_metadata` makes the trust model clear and avoids accidentally accepting client-controlled org state during the Supabase Auth cutover.

## Consequences

### Good

- Browser org context comes from a server-controlled Supabase metadata field.
- Client-supplied `x-playaos-org-id` is ignored on org-host routes.
- Users missing trusted org metadata fail closed instead of reaching API handlers that return `Org context required`.

### Bad

- Supabase users without populated `app_metadata.org_id` must reauthenticate or be repaired before accessing protected org-host routes.
- Future multi-org account switching needs an explicit trusted org-selection mechanism rather than relying on user metadata.

## What we considered and rejected

- **Forward `user_metadata.org_id` as a fallback** — rejected because end users can update `user_metadata`.
- **Leave missing org context to API handlers** — rejected because the proxy already knows the request is for an org host and can fail closed earlier.
- **Trust incoming `x-playaos-org-id` when Supabase auth succeeds** — rejected because request headers are client-controlled unless rewritten by middleware.
