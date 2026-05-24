# ADR-020: Supabase Auth token claims

**Status**: Accepted
**Date**: 2026-05-24
**Context**: Supabase OAuth Server issues the access tokens that camp portals, SDK clients, and API callers will use. PlayaOS RLS and app code still need org/profile context on those tokens.

## Decision

Use a Supabase Custom Access Token Hook named `public.custom_access_token_hook(event jsonb)` to add PlayaOS claims to OAuth-issued access tokens:

- `org_id` from the local OAuth client mapping,
- `profile_id` from the user's profile in that org,
- `profile_role` from the profile row.

The hook only processes OAuth tokens that include `claims.client_id`. Direct auth-app/platform login tokens pass through unchanged because they are not org-scoped.

The hook maps:

- `event.claims.client_id` → `oauth_clients.supabase_client_id` or legacy `oauth_clients.client_id`,
- `event.user_id` → `profiles.supabase_user_id`,
- both rows constrained by the same `org_id`.

RLS helpers now understand the new claim shape while preserving the Clerk fallback during migration:

- `current_org_id()` prefers top-level `org_id`, then falls back to `publicMetadata.orgId`,
- `current_supabase_user_id()` returns a UUID `sub` claim when present,
- `current_profile_id()` returns the injected PlayaOS profile UUID.

## Rationale

Supabase owns token issuance after the OAuth Server handoff. The custom access token hook is the narrowest place to add local tenancy context without building a parallel token service or asking each portal/API caller to resolve org membership on every request.

Keeping direct login tokens unscoped matches the product model: platform login can list multiple orgs, while OAuth login through a camp/client is already tied to a single org.

The helper migration keeps existing Clerk-backed RLS policies alive while enabling future Supabase-token policy rewrites to use stable SQL helpers instead of repeating JSON claim paths.

## Consequences

### Good

- Supabase-issued OAuth tokens carry the org/profile claims needed by camp portals and SDK/API callers.
- Revoked local OAuth clients stop receiving PlayaOS claims.
- The change is additive for existing Clerk-backed RLS flows.

### Bad

- The hook depends on `supabase_auth_admin` grants and policies against `oauth_clients` and `profiles`.
- Tokens for users without a profile in the OAuth client's org remain unscoped and must be rejected by downstream app/RLS checks.
- Existing RLS policies still need a later cutover from `clerk_user_id` checks to Supabase/profile helpers.

## What we considered and rejected

- **Resolve org/profile in every API request** — rejected because it duplicates tenancy lookup logic and weakens RLS as the primary boundary.
- **Always inject an org for direct login** — rejected because a user may belong to multiple orgs and platform login is not camp-specific.
- **Replace every RLS policy in this PR** — rejected because the runtime still has Clerk-authenticated paths; the broader policy rewrite belongs with the portal/API cutover slice.
