# ADR-024: Portal resolves org from host, not from JWT claims

**Status**: Accepted
**Date**: 2026-05-27
**Context**: After the portal Supabase-auth cutover (PLA-639), `apps/portal` middleware and `requirePortalAuth` required `org_id`/`profile_id`/`profile_role` claims on the Supabase access token (`supabaseClaimsToOrgContext`). But [ADR-020](./020-supabase-auth-token-claims.md) intentionally leaves **direct (session-mode) login tokens unscoped** — the `custom_access_token_hook` only injects org claims when an OAuth `client_id` is present. A normal camp-portal login (`{slug}.playaos.app` → `auth.playaos.app/c/{slug}/login`, session mode, no `client_id`) therefore produces a token with no org claims. The portal rejected it → redirected to `/login` → auth bounced it back → **redirect loop** (caught after 2 bounces by `apps/auth` `loop-counter.ts`). This affected every direct portal login; only the OAuth/SDK exchange path worked. (PLA-647)

## Decision

The portal authenticates on a **verified session identity** and resolves tenancy from the **request host**, not from JWT org claims:

- **Middleware** (`apps/portal/src/middleware.ts`): a Supabase session that verifies (valid `sub`) is authenticated. It forwards `x-playaos-auth-provider`, `x-playaos-supabase-user-id`, and `x-playaos-supabase-token`. Org/profile claims, when present, are forwarded as an optional fast-path (`x-playaos-org-id`/`x-playaos-profile-id`) — they are no longer required to authenticate.
- **`requirePortalAuth`** (`packages/portal-auth/src/portal.ts`): resolves the org from the host (`resolveOrgFromHost`, via `x-org-host`) and looks up the profile by the unique pair `(org_id, supabase_user_id)` (`profiles_supabase_user_id_org_id_key`). The org claim on the token is no longer consulted for direct-login sessions; the bearer path resolves the same way from the verified `sub`.

The OAuth/SDK claims path from ADR-020 is unchanged — when claims exist they are still forwarded and honored.

## Rationale

A Supabase session is a single global identity (`auth.users`); a camp's org is a function of the subdomain. Baking one `org_id` into a global session token is ambiguous for multi-camp users, which is exactly why ADR-020 left direct-login tokens unscoped and stated that downstream must handle them. This ADR is that downstream handling: the host pins the org, the verified `sub` pins the user, and the unique `(org_id, supabase_user_id)` index makes the profile lookup deterministic and cross-tenant-safe — the same shape the Supabase RLS policies already use (`p.supabase_user_id = current_supabase_user_id() AND p.org_id = …`).

This does not weaken RLS as a boundary (the ADR-020 rejection of "resolve org in every request"): RLS is still enforced via `dbRls`. This change only establishes the **portal app-session context**, where the org is unambiguous from the host rather than freely resolved.

## Consequences

### Good

- Direct camp-portal logins work; the redirect loop is gone.
- Multi-camp users are handled correctly — one global session, org chosen by the subdomain they visit.
- A signed-in user with no profile in a camp resolves to `null` → `AuthError` (a handled error), not a loop.
- No per-camp OAuth client provisioning is required for the primary login path.

### Bad

- When org claims are absent, the portal performs one profile lookup per request to resolve the session profile (already the case inside `requirePortalAuth`; middleware stays DB-free on the edge).
- The middleware now lets any verified session reach pages; org-membership authorization is enforced by `requirePortalAuth`, so pages/actions must call it (the established pattern).

## What we considered and rejected

- **Route portal logins through OAuth exchange** (per-camp `client_id` + `mode=exchange`) so the hook injects claims — rejected: heavier (PKCE + per-camp client provisioning) for the primary login path, and `client_id → one org` still can't serve a multi-camp user from one global session.
- **Keep claims-required** — rejected: this is the status quo that produces the loop.

## Related / prerequisite

- Refines [ADR-020](./020-supabase-auth-token-claims.md) (clarifies how the portal handles the intentionally-unscoped direct-login token) and [ADR-023](./023-supabase-org-header-forwarding.md) (org header forwarding).
- **Hook enablement (confirmed)**: the `custom_access_token_hook` **is enabled in Supabase prod** (confirmed 2026-05-27), so the OAuth/SDK exchange path receives org claims. This confirms the loop was purely the claims-required seam above: a direct login has no `client_id`, so the hook skips it and the token is unscoped — the host-based resolution in this ADR is what makes that path work and does not depend on the hook.
- **Config drift (follow-up)**: `supabase/config.toml` still has `[auth.hook.custom_access_token]` commented out even though prod has it enabled. The declarative config should be updated to match prod so a fresh `supabase config push` / local replay reproduces the hook. Tracked separately from this fix.
