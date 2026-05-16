# Auth App Design — `auth.playaos.app`

**Date:** 2026-05-16
**Linear:** [PLA-490](https://linear.app/feelingmindful/issue/PLA-490) (depends on this design landing first)
**Status:** Design approved; ADR-014 captures the formal decision; implementation gated on threat model writeup
**Related:** PLA-481 (embed applications API), PLA-489 (admin write hooks), PLA-486 (docs), [ADR-014](../decisions/014-auth-app-clerk-mitm.md)

## Problem

External camps embedding PlayaOS need a hosted login surface so their applicants and admins can authenticate without each camp implementing Clerk themselves. PlayaOS's internal services (portal, platform) currently host their own login forms with subtle divergence over time. We want a single auth surface — branded per camp — that serves both external SDK consumers and internal apps as a first-class identity provider.

## Decision

Extract auth into a dedicated app, **`apps/auth/`**, deployed to **`auth.playaos.app`**. Treat it as a long-term IdP for the entire product. Use a hybrid session model: Clerk's `.playaos.app`-scoped session cookie continues to authenticate internal apps (no change to their request-handling code); external SDKs get a PKCE-based code-exchange flow that yields short-lived JWTs.

## Architecture

### Two consumer modes, one app

| Consumer | URL they redirect to | What they get back |
|---|---|---|
| Internal apps (`{slug}.playaos.app`, `app.playaos.app`) | `auth.playaos.app/c/{slug}/login?return_to=…` | Clerk session cookie scoped to `.playaos.app` + 302 back to `return_to` |
| External SDK (browser, "public client") | `auth.playaos.app/c/{slug}/login?return_to={external}&mode=exchange&code_challenge=…&state=…` | 302 back to `return_to?code={one_shot}&state=…`; SDK POSTs the code + PKCE verifier to `/api/auth/v1/exchange`, receives `{ idToken, expiresAt }` |
| External SDK (server, "confidential client") | Same as browser, plus a `client_secret` registered with the org | Same response; refresh token returned in body |

Per-camp white-label comes from the path segment `/c/{slug}/`. Auth resolves the slug → org row, reads camp branding (`getCampBranding()`), and renders the camp's logo, colors, and copy. Slug-not-found returns a neutral PlayaOS "Camp not found" page.

### Monorepo structure

```
apps/
  auth/                        ← NEW: Next.js app deployed to auth.playaos.app
    src/app/
      c/[slug]/
        login/page.tsx
        login/sso-callback/page.tsx
        sign-up/page.tsx
      api/auth/v1/
        exchange/route.ts      ← POST one-shot code → JWT
        refresh/route.ts       ← POST refresh token → new JWT
        userinfo/route.ts      ← GET with Bearer → profile fields
      _not-found.tsx           ← "Camp not found"
    src/lib/
      branding.ts              ← reads orgs.auth_* columns
      exchange.ts              ← code issuance + redemption (DB-backed, single-use)
      jwt.ts                   ← short-lived signed tokens (ES256)
      oauth-client.ts          ← public/confidential client validation

packages/
  auth/                        ← NEW: shared auth primitives
    src/
      verify.ts                ← verifyPlayaOSToken(jwt) for backend services
      types.ts                 ← TokenClaims, ExchangeCode
```

`packages/auth/` is server-only. Backends (`services/api`, root `src/`, `apps/portal`) import it to verify external-issued JWTs. No runtime UI dependencies.

## Token-exchange flow (external SDK)

Browser ("public client") flow:

```
1. User clicks "Sign in" on the external site
2. SDK generates a PKCE code_verifier + state, persists both in localStorage
3. SDK navigates to:
   https://auth.playaos.app/c/{slug}/login
     ?return_to=https://camp-site.example.com/auth/callback
     &state={state}
     &code_challenge={sha256(verifier)}
     &mode=exchange
     &client_id=pk_oauth_…
4. auth.playaos.app renders branded login. User authenticates via Clerk.
5. On Clerk success, auth.playaos.app:
   - INSERT into exchange_codes (code, org_id, profile_id, code_challenge, expires_at, return_to, client_id, redeemed_at: null)
   - 302 → {return_to}?code={code}&state={state}
6. SDK callback verifies state matches, POSTs to:
   POST https://auth.playaos.app/api/auth/v1/exchange
     { code, code_verifier, client_id }
7. Exchange endpoint, in a single transaction:
   - SELECT row WHERE code = ? AND redeemed_at IS NULL FOR UPDATE
   - Reject if expired (>60s old) or already redeemed
   - Verify SHA-256(code_verifier) == code_challenge (PKCE)
   - Verify return_to ∈ oauth_clients.redirect_uris
   - UPDATE redeemed_at = NOW()
   - Issue JWT { sub: profileId, org: orgId, scope: "embed", exp: now+15m }
   - Return { idToken, expiresAt }
8. SDK stores idToken in memory. Subsequent embed API calls send
   it as Authorization: Bearer {idToken} alongside X-Camp-Key.
```

Server ("confidential client") flow is identical except step 6 also includes a `client_secret`, and the response includes a `refresh_token` that the consumer stores server-side.

### Public vs confidential clients

| Mode | Confidentiality | Auth method | Refresh storage |
|---|---|---|---|
| **Browser SDK** ("public client") | Code ships in the page | PKCE only | No refresh token issued. On expiry, silent re-auth via `auth.playaos.app/c/{slug}/login?prompt=none` (Clerk's `.playaos.app` cookie carries the user — no UI shown) |
| **Server SDK** ("confidential client") | Has a secure backend | `client_secret` + PKCE (defense in depth) | `refresh_token` in exchange body; consumer stores server-side; presents to `/api/auth/v1/refresh` with `client_secret`; rotated on every call |

External camps register their integration in `{slug}.playaos.app/admin/settings/integrations` and receive a `client_id` (`pk_oauth_*`) plus, for confidential clients, a `client_secret` shown once.

### Token format and claims (JWT, ES256-strict)

JWT with ES256 (P-256 elliptic-curve signature). Paseto considered and rejected — see [ADR-014](../decisions/014-auth-app-clerk-mitm.md) §JWT vs Paseto. Public keys distributed via JWKS at `https://auth.playaos.app/.well-known/jwks.json` for rotation.

```json
{
  "sub": "<profileId>",
  "org": "<orgId>",
  "role": "applicant | member | admin | super_admin",
  "scope": "embed",
  "iss": "https://auth.playaos.app",
  "aud": "<orgId>",
  "iat": 1234567890,
  "exp": 1234568790
}
```

`packages/auth/verify.ts` enforces a hard allowlist — every verify call:
- `algorithms: ["ES256"]` (rejects `alg: none`, HS*, anything else — closes the algorithm-confusion class)
- `issuer: "https://auth.playaos.app"` is required
- `audience: expectedAud` is required (mismatch → 401)
- Expired → 401

**Token TTL:** 15 minutes by default. Consumers requiring tighter revocation latency can set `oauth_clients.requires_short_session = true` to receive 5-minute tokens — see [ADR-014](../decisions/014-auth-app-clerk-mitm.md) §Backchannel logout for the rationale.

## Custom domains (Phase 2+)

End-users see the camp's URL in the address bar during login. Implement via `orgs.auth_custom_domain` column (nullable, unique); Next.js middleware in `apps/auth/` resolves the request host → org row and renders that camp's branded surface. Vercel provisions certificates automatically for added custom domains.

CNAMEs do **not** fix cross-origin cookie sharing — a cookie set with `Domain=.playaos.app` from a request to `auth.brcpickleballcamp.com` is rejected by browsers (eTLD+1 mismatch). The refresh-storage problem is solved by the confidential-client flow above (refresh in response body, not cookie). Custom domains are purely a branding feature.

| Scope | Where it works |
|---|---|
| Cookies | `auth.playaos.app` only (Clerk session cookie for the IdP itself; no browser-SDK refresh cookie — browser clients re-auth via `prompt=none`) |
| Branding | `auth.playaos.app/c/{slug}/` AND custom domains like `auth.brcpickleballcamp.com` |
| Token exchange | Both; tokens are JWTs and don't care about issuing host |

## Database schema additions

```sql
ALTER TABLE orgs ADD COLUMN auth_logo_url text;
ALTER TABLE orgs ADD COLUMN auth_primary_color text;
ALTER TABLE orgs ADD COLUMN auth_legal_copy text;
ALTER TABLE orgs ADD COLUMN auth_custom_domain text UNIQUE;
ALTER TABLE orgs ADD COLUMN auth_show_powered_by boolean NOT NULL DEFAULT true;

CREATE TABLE oauth_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id),
  client_id text NOT NULL UNIQUE,           -- pk_oauth_*
  client_secret_hash text,                  -- bcrypt; NULL for public clients
  type text NOT NULL CHECK (type IN ('public', 'confidential')),
  redirect_uris text[] NOT NULL,            -- allowlist
  name text NOT NULL,
  requires_short_session boolean NOT NULL DEFAULT false,
                                            -- Per ADR-014 §7: opt-in to 5-min idTokens
                                            -- as the interim mitigation until OIDC
                                            -- backchannel logout lands.
  created_at timestamptz DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX oauth_clients_org_id_idx ON oauth_clients(org_id);

CREATE TABLE exchange_codes (
  code text PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES orgs(id),
  profile_id uuid NOT NULL REFERENCES profiles(id),
  client_id text NOT NULL REFERENCES oauth_clients(client_id),
  code_challenge text NOT NULL,
  return_to text NOT NULL,
  expires_at timestamptz NOT NULL,
  redeemed_at timestamptz                   -- NULL until single-use redemption
);
CREATE INDEX exchange_codes_expires_at_idx ON exchange_codes(expires_at)
  WHERE redeemed_at IS NULL;

CREATE TABLE refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,          -- sha256 of token
  org_id uuid NOT NULL REFERENCES orgs(id),
  profile_id uuid NOT NULL REFERENCES profiles(id),
  client_id text NOT NULL REFERENCES oauth_clients(client_id),
  parent_id uuid REFERENCES refresh_tokens(id),  -- rotation chain
  used_at timestamptz,                      -- NULL until used; reuse = chain compromise
  expires_at timestamptz NOT NULL,
  invalidated_at timestamptz,               -- set when a reuse-detection cascade kills the chain
  created_at timestamptz DEFAULT now()
);

-- Per ADR-014: refresh-token reuse detection is chain-scoped; reuse events
-- log here so admins can manually escalate to wider session invalidation.
CREATE TABLE security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id),
  profile_id uuid REFERENCES profiles(id),
  client_id text REFERENCES oauth_clients(client_id),
  event_type text NOT NULL,                 -- "refresh_reuse_detected", "exchange_code_replay", "cross_org_token_rejected"
  metadata jsonb,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX security_events_org_id_idx ON security_events(org_id, created_at DESC);
```

## Migration plan — 3 PRs

| Phase | PR scope | Risk |
|---|---|---|
| **1. Stand up `apps/auth`** | New app, new routes, new schema, new `packages/auth`. Internal apps untouched. External SDK can opt-in via `<PlayaOSLogin />` from `@playaos/react`. | Low — additive only. Existing login flows continue to work. |
| **2. Internal redirects** | `src/app/(app)/(auth)/login/page.tsx` becomes a server-side 302 to `auth.playaos.app/c/{slug}/login?return_to={current_url}`. Same for sign-up, sso-callback. Keep the route files (don't delete) so we can revert by flipping `NEXT_PUBLIC_AUTH_APP_ENABLED`. | Medium — every internal user hits the new flow. Env flag gates rollback. |
| **3. Cleanup** | Delete the deprecated `(auth)/login/*` source files. Remove the env flag. Update `requireOrgContext` / `requirePortalAuth` doc comments to point at the new surface. | Low — code deletion, no behavior change. |

## Ops checklist (Phase 1)

| Item | Notes |
|---|---|
| Vercel project `playa-os-auth` | Tied to `apps/auth/`; preview deploys enabled (unlike portal/platform, which CLAUDE.md notes have previews disabled for cost — auth is small enough to keep them on for review-time verification) |
| `auth.playaos.app` DNS + cert | A/CNAME to Vercel; auto-provisioned |
| Clerk dashboard config | Add `auth.playaos.app` + `*.playaos.app` allowed origins; verify session cookie `Domain=.playaos.app` |
| `AUTH_JWT_PRIVATE_KEY` / `AUTH_JWT_PUBLIC_KEY` | ES256 keypair; private in `apps/auth/` env only; public distributed to `packages/auth/verify.ts` consumers |
| `NEXT_PUBLIC_AUTH_APP_ENABLED` | Boolean env on portal/platform; gates Phase 2 redirects so we can revert without a deploy |
| Rate limit on `/api/auth/v1/exchange` | Reuse the dual-bucket pattern from PLA-481: 60/min per `client_id` + 20/min per `(client_id, ip)` |

## ADR + threat model — blocks Phase 1 PR

Per CLAUDE.md ADR triggers (`src/lib/auth/` changes) and PLA-490 AC:

1. **`docs/decisions/NNN-auth-app-clerk-mitm.md`** captures:
   - The decision to extract auth into a dedicated app
   - Hybrid session model (Clerk cookie internal + JWT external)
   - Public/confidential OAuth client distinction
   - Why PKCE + DB-enforced single-use codes are the trust boundary, not the JWT itself
2. **Threat model writeup** (Linear comment on PLA-490 + companion doc):

| Threat | Mitigation |
|---|---|
| Code interception | PKCE — verifier never crosses the wire |
| Code replay | DB single-use enforcement (`redeemed_at IS NULL FOR UPDATE`) + 60s expiry |
| CSRF on callback | `state` param matched on return |
| XSS in consumer site | idToken in memory only. Browser clients have no refresh artifact — they silently re-auth at `auth.playaos.app/c/{slug}/login?prompt=none` when the idToken expires. Confidential clients store refresh tokens server-side (response body, never browser-readable). |
| Refresh token theft | Rotation on every use + reuse detection. Reuse → chain invalidated (set `invalidated_at` on every row in the chain), security event logged for admin escalation. Scope is chain-only by design (ADR-014 §refresh reuse); broader invalidation is an admin action via the security events page, not an automatic cascade. |
| Cross-org token use | JWT `aud` claim is orgId; `verifyPlayaOSToken` rejects mismatched aud |
| Open redirect | `return_to` validated against `oauth_clients.redirect_uris` allowlist |
| Clerk session hijack | Unchanged from today; existing Clerk threat model applies |

## Testing strategy

- **Unit:** PKCE verifier matching; single-use enforcement; JWT signature + claims; redirect URI allowlist; refresh rotation + reuse detection
- **Integration:** `apps/auth` against a test Clerk env — happy path login, exchange, refresh, expired token rejection, cross-org rejection
- **E2E (Playwright):** External demo site at `apps/auth/test-consumer/` runs the full browser flow with PKCE; second test exercises the confidential server flow via a minimal Node script

## Summary of consumer-facing surface

| Surface | URL or call site | Purpose |
|---|---|---|
| End-user login (per-camp) | `auth.playaos.app/c/{slug}/login` (or custom domain) | Branded |
| Internal app login (Phase 2+) | Auto-redirects to `/c/{slug}/login` | Same surface, return-to home |
| External SDK (browser) | `<PlayaOSLogin clientId={...} />` from `@playaos/react` | PKCE flow |
| External SDK (server) | `playaosAuth.exchange({ code, codeVerifier, clientId, clientSecret })` | Confidential flow |
| Backend verifies token | `verifyPlayaOSToken(jwt, { expectedAud })` from `@playaos/auth` | ES256 + aud check |

## Resolved decisions (see [ADR-014](../decisions/014-auth-app-clerk-mitm.md))

1. **Token format** → JWT/ES256 with strict allowlist on the verify side. Paseto considered and rejected: the algorithm-confusion attacks it defends against are library-misuse issues that `packages/auth/verify.ts`'s explicit `algorithms: ["ES256"]` allowlist closes; JWT's tooling ubiquity is decisive for enterprise verifiers.
2. **Refresh-token reuse scope** → Chain only. On reuse: mark every `refresh_tokens` row in the chain with `invalidated_at = now()`, write a `refresh_reuse_detected` row to `security_events`. Admins can manually escalate to wider session kill via the security events page.
3. **Backchannel logout** → Deferred. Interim mitigation: configurable token TTL via `oauth_clients.requires_short_session` (5 min instead of 15). OIDC standard backchannel logout is a Phase 3+ feature gated on enterprise customer demand.

## Phase 2+ follow-ups

- **OIDC backchannel logout** — implement `backchannel_logout_uri` on `oauth_clients`, sign and POST logout tokens to consumers on user signout. New Linear issue, blocked on demand signal.
- **Custom domains** — `orgs.auth_custom_domain` resolution middleware. Vercel handles cert provisioning automatically. Implement when first external camp asks.
- **Admin security events UI** — `{slug}.playaos.app/admin/settings/security` page that surfaces `security_events` rows; "Kill all sessions for this user" button as the escalation path for refresh-reuse events.
