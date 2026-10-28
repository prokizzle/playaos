# Decision: Authentication Provider and Session Model

## Context

Members need one account that reaches every camp they belong to, across separate subdomains, with
per-camp roles. The product previously ran on Clerk.

## Decision

Supabase Auth is the account source (ADR-018). A dedicated auth app at `auth.playaos.app` owns
sign-in; in-repo login routes are thin redirects to it.

A `profiles` row links a Supabase user to a camp, unique on `(supabase_user_id, org_id)` — so one
person holds one profile per camp. Roles live on the profile, and a Supabase auth hook syncs
role and org into the access-token claims that RLS policies read.

Sessions are shared across subdomains via a cookie scoped to the base domain.

## Rationale

Consolidating on Supabase — already the database, storage, and realtime provider — removed a
second identity system and let RLS policies read the same claims the application does, so
authorization is expressed once.

Per-org profiles rather than global roles fall directly out of the tenancy model: being an admin
is a fact about a person *in a camp*, not about the person.

## Alternatives Considered

Clerk was the prior implementation and was fully removed, including its columns (PLA-926). The
migration path is recorded across ADR-014 and ADR-018.

## Outcomes

- 2026-10-18: Credential settings render at `/account/settings`, outside the persistent member
  onboarding layout. The prior `/member/settings/account` URL redirects there in middleware only
  after session authentication, preserving rotated cookies. The settings page and actions retain
  camp identity checks; the shared header and settings panes provide return navigation, the account menu, Appearance and Preferences.
  This keeps fresh loads and client navigation independent of preparation data without allowing
  cached layouts to bypass other camp gates.

Cross-subdomain sessions require every deployment to point at the same Supabase project;
mismatches caused production redirect loops, which is why a loop-breaker exists in the auth app.

The independent settings route retains the shared missing-profile redirect to `/no-access`; unrelated authentication or infrastructure failures still propagate.

## Related

- [Anti-pattern: Pathname exceptions in persistent layouts](../knowledge/anti-patterns/pathname-gates-in-persistent-layout.md)


- [Decision: Apple Session Revocation](054-apple-session-revocation.md)

- [Project Intent](../intent/project-intent.md)
- [Feature: Authentication and Access Control](../intent/feature-authentication.md)
- [Decision: Multi-Tenancy Model](003-multi-tenancy-model.md)
- [Pattern: Server Action Authorization](../knowledge/patterns/server-action-authorization.md)
- ADRs: [018](../../docs/decisions/018-supabase-auth-account-source.md), [020](../../docs/decisions/020-supabase-auth-token-claims.md)

- [Feature: AI Agent Access](../intent/feature-ai-agent-access.md)
- [Anti-Pattern: Trusting Client-Supplied Identity](../knowledge/anti-patterns/trusting-client-supplied-identity.md)


### Diagnostic outcome — 2026-10-28 (PLA-1069)

Successful OAuth verifier-write checks are breadcrumbs, not standalone Sentry messages. Missing verifier cookies remain warning events flushed before provider navigation. Genuine provider/session/exchange exceptions remain reportable; no blanket PKCE filter was added. See [auth instrumentation ADR](../../docs/decisions/034-auth-app-sentry-instrumentation.md).

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation.
