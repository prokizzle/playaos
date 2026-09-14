# ADR-090: Verified custom domains attach to Vercel and unlock auth redirects

**Status**: Accepted
**Date**: 2026-09-14
**Context**: PLA-1221 (split from PLA-1178). Platform settings already store `organizations.customDomain` / `authCustomDomain`, and portal middleware resolves hosts by `customDomain`. The auth redirect allowlist was still env-only (`ALLOWED_REDIRECT_ORIGINS`), and saving a domain did not attach it to a Vercel project for CNAME/SSL. Waffles needs `wafflecamp.com`; other camps should get the same path by submitting a domain in settings.

## Decision

When a plan-allowed org saves a custom domain:

1. **Persist** the hostname on `organizations.customDomain` (and optionally `authCustomDomain`).
2. **Attach** it to the matching Vercel project via the Domains API (portal project for `customDomain`; auth project for `authCustomDomain` when configured).
3. **Surface** DNS instructions (CNAME for subdomains, apex/Vercel verification records when
   available) and verification status in platform settings.
4. **Gate auth redirects** on verification: `custom_domain_verified_at` / `auth_custom_domain_verified_at` are set only after Vercel reports the domain verified. Unverified hosts are **never** accepted as post-login redirect origins.
5. Keep `ALLOWED_REDIRECT_ORIGINS` as a break-glass env overlay.

Camp session bounce after login stays on `{slug}.{BASE_DOMAIN}`. Shared Supabase cookies are
scoped to `.{BASE_DOMAIN}`; bouncing to a custom host would drop the session. Absolute redirect
allowlisting (verified origins + env overlay) is for cross-host apps that use the member-token
handoff (ADR-086), not cookie-bearing portal bounce.

## Rationale (or "Why X over Y")

**Typed domain ≠ trusted origin.** Adding a settings field to the redirect allowlist without DNS proof is an open-redirect / account-takeover vector. Verification is the trust boundary.

**Vercel Domains API is the CNAME/SSL path we already run on.** Automating attach + showing the CNAME target is enough for "connect existing domain"; OpenSRS purchase and Squarespace Connect stay out of scope.

**Env allowlist alone does not scale.** Every camp domain would need a deploy or secret edit. DB-backed verified origins scale with settings.

### Rejected

- **Allowlist on save without verification.** Open redirect.
- **Full `org_domains` + OpenSRS purchase table now.** Overbuilds PLA-1221; revisit from the 2026-03-06 design when selling domains.
- **Hardcode `wafflecamp.com` in env for PLA-1178 only.** Leaves every other camp on the broken path and creates Waffles-shaped special cases.

## Consequences

### Good

- Camps self-serve custom domains; Waffles uses the same path.
- Auth redirects stay fail-closed until DNS proves ownership.
- Portal already resolves by `customDomain`; Vercel attach makes that host actually reachable with SSL.

### Bad / Risks

- Requires `VERCEL_TOKEN`, team id, and portal (and optionally auth) project ids on the platform app.
- Shared Supabase cookie domain is still `.{BASE_DOMAIN}` — a verified custom host does not automatically share the session cookie. Cross-host apps (e.g. waffles-admin on `wafflecamp.com`) still need the ADR-086 member-token handoff; this ADR only covers redirect allowlisting and hosting attach.
- Clearing or changing a domain must remove/reattach on Vercel and clear verification timestamps.

## Related

- [ADR-085: Waffles consumes the public API](085-waffles-consumes-the-public-api.md)
- [ADR-086: Member token alongside org key](086-api-member-token-alongside-org-key.md)
- PLA-1221, PLA-1178
- Design draft: `docs/plans/2026-03-06-custom-domains-design.md`
