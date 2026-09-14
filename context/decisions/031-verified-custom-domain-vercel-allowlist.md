# Decision: Verified custom domains attach to Vercel and unlock auth redirects

## Context

Platform settings already stored `customDomain` / `authCustomDomain`, and portal middleware
resolved hosts by `customDomain`, but the auth redirect allowlist was env-only and saving a
domain did not attach it to Vercel for CNAME/SSL. Camps (including Waffles on `wafflecamp.com`)
need a self-serve path.

## Decision

- Saving a plan-allowed custom domain attaches it to the portal Vercel project (auth project for
  `authCustomDomain` when configured) and shows DNS instructions (CNAME / apex / Vercel records).
- `custom_domain_verified_at` / `auth_custom_domain_verified_at` are set only after Vercel reports
  DNS/SSL verified. Unverified hosts never enter the auth redirect allowlist.
- `ALLOWED_REDIRECT_ORIGINS` remains a break-glass env overlay.
- Camp session bounce stays on `{slug}.{BASE_DOMAIN}` (cookies are `.{BASE_DOMAIN}`); verified
  custom origins are for absolute redirect allowlisting / hosting, not cookie session bounce.

## Rationale

Typed domain ≠ trusted origin. Without DNS verification, settings would be an open-redirect vector.

## Consequences

- Requires Vercel token + project ids on the platform app.
- Shared Supabase cookie domain is still `.{BASE_DOMAIN}` — custom hosts need ADR-086 handoff for
  cross-host session apps.

## Related

- ADR: [docs/decisions/090-verified-custom-domain-vercel-allowlist.md](../../docs/decisions/090-verified-custom-domain-vercel-allowlist.md)
- Feature: [Authentication](../intent/feature-authentication.md), [Multi-tenancy](../intent/feature-multi-tenancy.md)
- Issues: PLA-1221, PLA-1178
