# ADR-018: Supabase Auth as the account source

**Status**: Accepted
**Date**: 2026-05-24
**Context**: PlayaOS is replacing Clerk as the human account provider before enabling Supabase OAuth Server for camp portals and SDK/API authorization. There are no production users, so this is a greenfield account-source cutover rather than a user migration.

## Decision

Use Supabase Auth as the canonical account source for `auth.playaos.app`.

`apps/auth` owns signup, login, social-provider redirects, OAuth callback exchange, and post-auth routing. It uses `@supabase/ssr` so browser sign-in writes the Supabase session into cookies that Server Actions can read. In production-shaped environments, those cookies are scoped to the parent `.{BASE_DOMAIN}` so later portal/platform runtime auth can read the same session across subdomains. The `profiles` table gets a nullable `supabase_user_id` column referencing `auth.users(id)`; the existing `profiles.id` remains the app-level profile ID and the existing Clerk fields stay during the transition.

Direct login routing is:

- platform-capable users (`admin` or `super_admin`) go to `app.{BASE_DOMAIN}`,
- member-only users with one camp go to that camp portal,
- member-only users with multiple camps go to an auth-app camp chooser.

Portal/platform middleware and server-action helpers continue using Clerk until the later runtime cutover phase. That keeps this phase bounded to the user pool and auth surface.

## Rationale

Supabase OAuth Server issues tokens keyed to Supabase Auth users. Creating those users first lets the OAuth Server/Auth Hook work use `auth.users.id` directly instead of carrying a second identity mapping through the OAuth implementation.

Using `@supabase/ssr` follows Supabase's current Next.js App Router guidance: browser and server clients share cookie-backed PKCE sessions, and OAuth callbacks exchange an auth code for the session before redirecting to the app's completion route.

Keeping `profiles.id` as the profile identity avoids a broad data-model rewrite. A Supabase user can have profiles in multiple orgs, so `supabase_user_id` is nullable and uniquely indexed per `(supabase_user_id, org_id)` when present.

## Consequences

### Good

- The auth app can create accounts without Clerk.
- Phase 2 OAuth Server work can rely on Supabase `auth.users.id`.
- Portal/platform runtime auth can be cut over separately, reducing rollback risk.
- Member-only direct login gets a camp chooser without changing platform multi-org management.

### Bad

- During the transition, two identity columns exist on `profiles`: `clerk_user_id` and `supabase_user_id`.
- Portal/platform will not fully benefit from Supabase Auth until the Phase 3 middleware/helper cutover.
- Supabase Auth provider configuration, especially Apple Sign In, is now a deployment prerequisite for the auth app.

## What we considered and rejected

- **Keep Clerk until OAuth Server is fully implemented** — rejected because Supabase OAuth Server tokens are tied to Supabase Auth users; delaying the account-source cutover would force more temporary identity glue into Phase 2.
- **Make `profiles.id` equal `auth.users.id`** — rejected because profiles are per-org and one human can belong to multiple camps.
- **Use the direct-login camp chooser for admins too** — rejected because platform already owns multi-org management for org owners/admins.
