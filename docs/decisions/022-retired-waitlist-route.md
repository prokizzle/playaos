# ADR-022: Retired waitlist route

**Status**: Accepted
**Date**: 2026-05-25
**Context**: The legacy waitlist UI depended on Clerk-era signup behavior and is removed during the Supabase Auth cutover. Stale `/waitlist` links may still exist on platform or camp hosts after the route module is deleted.

## Decision

Return `410 Gone` for `/waitlist` and nested `/waitlist/*` requests from `src/proxy.ts` before platform or portal auth gating runs.

The route is intentionally not kept in `PUBLIC_ROUTES`. `PUBLIC_ROUTES` should describe routes that still have a public runtime surface. `/waitlist` is retired, so the proxy handles it as a terminal gone response instead of allowing it through or redirecting unauthenticated visitors to `/login`.

## Rationale

The waitlist feature is not moving to Supabase Auth. Returning `410 Gone` communicates that the resource was deliberately removed and prevents stale bookmarks from looking like login-required application pages.

Handling this in the proxy keeps behavior consistent across `app.playaos.app`, org subdomains, custom org hosts, and the marketing host without reintroducing deleted route modules.

## Consequences

### Good

- Stale waitlist links receive an explicit retired-route response.
- The response happens before Supabase session checks, so unauthenticated visitors are not redirected into login for a removed feature.
- `PUBLIC_ROUTES` remains limited to routes that still exist as public surfaces.

### Bad

- Users following old links see a terse `410 Gone` response instead of a branded explanation.
- Future waitlist reintroduction must remove the proxy guard before adding a new route.

## What we considered and rejected

- **Keep `/waitlist` in `PUBLIC_ROUTES` and let it 404** — rejected because it relies on route absence rather than documenting the intentional retirement.
- **Redirect `/waitlist` to `/sign-up`** — rejected because the waitlist and signup are different product states; silently redirecting would obscure that the waitlist was removed.
- **Keep a branded waitlist-gone page** — rejected for this cleanup slice because it would preserve a deleted feature surface and add UI beyond the migration need.
