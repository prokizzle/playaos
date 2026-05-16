# ADR-014: Extract auth into `auth.playaos.app` as a Clerk-MITM IdP

**Status**: Proposed
**Date**: 2026-05-16
**Linear**: PLA-490
**Related**: [Design doc](../plans/2026-05-16-auth-app-design.md), ADR-002 (Supabase RLS + JWT Claims), ADR-013 (Drizzle RLS Enforcement), PLA-481 (embed applications API)

## Context

PlayaOS uses Clerk for authentication. Internal apps (`{slug}.playaos.app` portal, `app.playaos.app` platform) host their own login forms that call Clerk's API directly (`useSignIn`, etc.). External camps embedding PlayaOS (starting with BRC Pickleball Club — PLA-485) need a login surface their applicants and admins can use, but they should not be required to integrate Clerk themselves — that would expose Clerk's existence to consumers, force every external integrator to manage Clerk org IDs, and tie our auth implementation choices to every camp's release schedule.

PLA-481 shipped the first piece of the embed surface (anonymous applications) without authentication. PLA-489 (admin write hooks) and PLA-487 (Givebutter integration popup) both require authenticated end-users. PLA-490 was opened to spec the SSO solution; this ADR captures the formal decision.

A second pressure point: the two existing login implementations at `src/app/(app)/(auth)/login/platform-login-form.tsx` and `portal-login-form.tsx` have diverged subtly. Adding a third surface (external) without consolidation would compound the drift.

## Decision

### 1. Extract auth into a dedicated app at a distinct subdomain

A new `apps/auth/` (Next.js, deployed to `auth.playaos.app`) becomes the single login surface for PlayaOS — internal *and* external. It is the only place Clerk's JS components are loaded; it is the only place Clerk session cookies are set.

Internal apps continue to read Clerk's session cookie (`Domain=.playaos.app`) without code changes — they remain stateful consumers of a cookie they didn't set themselves, exactly as they are today. External SDK consumers go through an OAuth-style code-exchange flow that issues short-lived JWTs.

### 2. Hybrid session model

| Consumer | Authentication evidence | Why this shape |
|---|---|---|
| Internal (`{slug}.playaos.app`, `app.playaos.app`) | Clerk session cookie scoped to `.playaos.app` | Zero change to portal/platform request-handling code. `requireOrgContext` / `requirePortalAuth` continue to work unchanged. |
| External SDK | Short-lived JWT obtained via PKCE code exchange | External origins cannot read our session cookies. JWT is the only mechanism that works cross-origin without compromising the cookie-only `auth.playaos.app` boundary. |

A pure-OAuth design (internal apps also become OAuth clients of their own IdP) was considered and rejected — the migration cost across `requireOrgContext`, `requirePortalAuth`, every test mock, and every server action would be measured in months for negligible gain. The hybrid shape gets the external IdP benefit immediately and leaves internal apps untouched in Phase 1.

### 3. Per-camp branding via path segment

`auth.playaos.app/c/{slug}/login` resolves the slug → org row → camp branding (logo, primary color, legal copy). End-users see the camp's identity throughout the login flow. A neutral PlayaOS-branded fallback (`auth.playaos.app/login`) is reserved for the platform-admin flows (`app.playaos.app`).

Custom domains (`auth.brcpickleball.com` → CNAME → `auth.playaos.app`) are a Phase 2+ feature. **They do not solve cross-origin cookie sharing** — a `Domain=.playaos.app` cookie set in response to a request to `auth.brcpickleball.com` is rejected by browsers (eTLD+1 mismatch). They are purely a branding feature; the refresh-token flow uses response-body delivery for confidential clients, so cross-origin cookies aren't needed.

### 4. Public/confidential OAuth client distinction

External SDKs come in two flavors:

| Mode | Confidentiality | Auth | Refresh storage |
|---|---|---|---|
| **Browser** ("public client") | Code ships in the page; secrets cannot be kept | PKCE only (`code_verifier` ↔ `code_challenge`) | No refresh token issued. Silent re-auth via `auth.playaos.app/c/{slug}/login?prompt=none` (Clerk cookie on `.playaos.app` carries the user; no UI rendered) |
| **Server** ("confidential client") | Has a secure backend (Next.js Server Actions, Express, Koa) | `client_secret` + PKCE (defense in depth) | `refresh_token` in exchange response body; consumer stores server-side; presents to `/api/auth/v1/refresh`; rotated on every call |

External camps register their integration at `{slug}.playaos.app/admin/settings/integrations` and receive a `client_id` (`pk_oauth_*`) and optionally a `client_secret` (shown once for confidential clients).

### 5. JWT/ES256, strict, over Paseto

Tokens are JWT with ES256 signatures. Public keys served from `auth.playaos.app/.well-known/jwks.json` for rotation. Backends call `verifyPlayaOSToken(jwt, { expectedAud: orgId })` from a new `packages/auth/` server-only package.

**Paseto considered and rejected.** Paseto's pitch is that JWT's `alg` header is a footgun — algorithm confusion (`alg: none`, RS256→HS256 key confusion) has caused real CVEs. The decisive asymmetry: we control both ends of the trust path. `apps/auth` is the issuer; `packages/auth/verify.ts` is the canonical verifier. With a strict `algorithms: ["ES256"]` allowlist on every verify call (closes the algorithm-confusion class) and the `jose` library v5+ (no AlgValueExtraction bug), the attacks don't apply. JWT's ubiquity in API gateways (Vercel Edge, Cloudflare Workers, AWS Lambda authorizers, Kong, Auth0) and audit/compliance contexts is decisive for enterprise verifiers — Paseto requires a separate library at every integration boundary, and "are you using JWT?" gets asked far more often than "are you using Paseto?".

If a future security audit specifically flags JWT (e.g. for federation with untrusted issuers), revisit.

### 6. Refresh-token reuse detection: chain only

A reused refresh token is a strong theft signal — the legitimate holder rotated, the thief tries to use the now-invalidated token (or vice versa). On reuse detection:

1. Mark every row in the rotation chain with `refresh_tokens.invalidated_at = now()` (cascade via `parent_id` traversal).
2. Insert a `refresh_reuse_detected` row into `security_events` with the `(org_id, profile_id, client_id, metadata)` context.
3. Surface in the (Phase 2+) `{slug}.playaos.app/admin/settings/security` UI so admins can manually escalate by killing all sessions for the user.

**Wider invalidation scopes considered and rejected as defaults.** Invalidating all sessions for `(profile_id, client_id)` is more paranoid but UX-costly — a single false positive (network retry where the client thinks the previous call failed) forces re-auth across every device. Auth0, Okta, and Keycloak all default to chain-only for the same reason. The audit log path lets paranoid customers get wider-invalidation behavior on-demand without forcing it on everyone, and the system can be promoted to "all sessions" as a per-client setting later if telemetry justifies it.

### 7. Backchannel logout: deferred, with a TTL knob as the interim mitigation

OIDC Backchannel Logout 1.0 is the standard answer for "user signs out at the IdP; revoke their tokens at consumer sites." Implementation cost: a new `oauth_clients.backchannel_logout_uri` column, signed logout-token issuance, a retry queue with backoff, failure-handling UI, plus a receiver endpoint on every consumer site. That is a ~200-line PR with a separate security review, for zero current customer demand.

**Decision: defer.** The interim mitigation is a configurable token TTL via `oauth_clients.requires_short_session: boolean default false`. Default consumers get 15-minute idTokens. Consumers opting into short sessions get 5 minutes — which becomes the maximum propagation latency for a logout event. That covers the documented use cases (shared admin workstations, compliance contexts) without building the full backchannel infrastructure.

A Phase 3+ Linear issue tracks the OIDC implementation, gated on a concrete enterprise customer request.

## Rollout

3 PRs, each independently revertible:

| Phase | Scope | Risk |
|---|---|---|
| 1 | Stand up `apps/auth` + `packages/auth`, new schema, register-client UI. Internal apps untouched. External SDK can opt-in via `<PlayaOSLogin />` from `@playaos/react`. | Low — additive. |
| 2 | Internal apps' `src/app/(app)/(auth)/login/*` become server-side 302s to `auth.playaos.app/c/{slug}/login?return_to=…`. Keep route files; gate behind `NEXT_PUBLIC_AUTH_APP_ENABLED` for rollback. | Medium — every internal user hits the new flow. Env flag is the rollback. |
| 3 | Delete the deprecated `(auth)/login/*` source. Remove the env flag. Update `requireOrgContext` doc comments. | Low — code deletion. |

Phase 1 PR is blocked on the threat model writeup landing as a comment on PLA-490.

## Consequences

### Positive

- **Single source of truth for login UX** — branding, copy, A/B tests, password-reset flows all change in one app.
- **Externals get a real IdP** — JWT-based auth on the embed surface unlocks PLA-489 (admin write hooks) without ad-hoc auth schemes per endpoint.
- **Internal apps gain SSO across subdomains for free** — Clerk's `.playaos.app` cookie already does this; the auth-app extraction makes it explicit and centralized.
- **Per-camp branding extends to login** — a small but visible step toward fully white-label hosting (Phase 2+ custom domains).

### Negative

- **New attack surface** — `apps/auth` is now the most security-sensitive app in the system. The threat model writeup (PLA-490 AC) is required gating; security reviews on every PR touching `apps/auth/src/lib/`.
- **Cross-app deploy coordination** — Phase 2 changes the user-visible login flow simultaneously across portal + platform. Env flag rollback mitigates but does not eliminate this.
- **New schema surface** — five new columns on `orgs`, three new tables (`oauth_clients`, `exchange_codes`, `refresh_tokens`, `security_events`). Migration ordering matters: oauth_clients before exchange_codes (FK).
- **Operational complexity** — a fourth Vercel project (`playa-os-auth`), a new Clerk dashboard origin allowlist entry, a new JWKS endpoint to monitor.

### Neutral

- **No change to Clerk's role as the identity store** — Clerk continues to manage users, sessions, password recovery, SSO providers. `apps/auth` is the *UI* and *IdP wrapper*; Clerk is the IdP underneath.
- **Backward compat with the existing `src/app/(app)/(auth)/login/`** — preserved through Phase 2 via the env flag.

## Open follow-ups (separate tickets)

- OIDC backchannel logout (deferred per §7 above).
- Custom-domain support (Phase 2+ branding feature).
- Admin security events UI (`{slug}.playaos.app/admin/settings/security`).
- Federation with external IdPs (e.g. allow a camp to plug in their own Okta tenant) — out of scope for this ADR.
