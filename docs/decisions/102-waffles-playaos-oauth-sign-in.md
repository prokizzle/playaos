# ADR-102: waffles-admin signs users in through PlayaOS OAuth (authorization code + PKCE)

**Status**: Accepted
**Date**: 2026-10-07
**Context**: Cutover decision D8, following PlayaOS PR #2132 (merged) and waffles-admin #645 (merged): waffles-admin on `wafflecamp.com` needs a member token that [ADR-086](086-api-member-token-alongside-org-key.md)'s `memberAuth` accepts, and the shared `.playaos.app` session cookie cannot reach it.

## Amendment 2026-10-08: OAuth endpoints on `auth.playaos.app`

Waffles must not need a Supabase URL. `apps/auth` now exposes the OAuth endpoints under PlayaOS's own host:

| PlayaOS endpoint | Behaviour |
|---|---|
| `GET https://auth.playaos.app/oauth/authorize` | 302 to `{PLAYAOS_SUPABASE_URL}/auth/v1/oauth/authorize` with the query string unchanged |
| `POST https://auth.playaos.app/oauth/token` | Forwards the form body to `/auth/v1/oauth/token` and relays status and body (`Cache-Control: no-store`) |
| `POST https://auth.playaos.app/oauth/logout` | Forwards `Authorization` and the query (`?scope=local`) to `/auth/v1/logout` |

The forwards add the publishable `apikey` header and never log the body. Tokens are unchanged: Supabase still issues them with the PlayaOS issuer, so `memberAuth` (including the PLA-1381 `client_id` check) is unaffected.

In waffles-admin, every `{PLAYAOS_SUPABASE_URL}/auth/v1/oauth/…` and `/auth/v1/logout` reference in this ADR is replaced by `{NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL}/oauth/{authorize,token,logout}`, and the env `PLAYAOS_SUPABASE_URL` is replaced by the auth origin `https://auth.playaos.app`, read from the existing SDK env `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL`. PlayaOS-side references to `{PLAYAOS_SUPABASE_URL}` (issuer, admin client deletion) still mean the Supabase project.

**Why:** waffles-admin then knows only PlayaOS URLs. If PlayaOS moves off Supabase's OAuth server (still beta), only `apps/auth` changes.

**Cost:** one extra hop on code exchange and refresh, and `auth.playaos.app` becomes a dependency of token refresh. It was already one for consent.

## Context

[ADR-095](095-waffles-playaos-facade.md) gives waffles-admin one seam, `getPlayaos(memberToken)`, and ADR-086 says the token is a PlayaOS Supabase JWT sent as `X-PlayaOS-Member-Token`. Neither says how waffles-admin gets such a token. Until that is settled, `PLAYAOS_BACKEND=playaos` cannot be flipped. D8 was previously recorded only in a local note; this ADR is the record.

Placeholders used below: `{PLAYAOS_SUPABASE_URL}` is the PlayaOS Supabase project URL. PlayaOS reads it from `NEXT_PUBLIC_SUPABASE_URL ?? SUPABASE_URL` (`packages/auth/src/supabase.ts:73`); in waffles-admin it is a new server-only env, `PLAYAOS_SUPABASE_URL`. `{APP}` is the waffles-admin origin (`https://wafflecamp.com` in production).

### Why the shared session cookie cannot work

PlayaOS apps share one Supabase Auth session through an `@supabase/ssr` cookie scoped to `.{NEXT_PUBLIC_BASE_DOMAIN}` (`.playaos.app`). That is how `auth.playaos.app`, `app.playaos.app` and `{slug}.playaos.app` see the same login. Browsers do not send a `.playaos.app` cookie to `wafflecamp.com`, and a page on `wafflecamp.com` cannot set one. ADR-086 (`docs/decisions/086-api-member-token-alongside-org-key.md:65`) already notes that a Waffles host outside `.playaos.app` has to convey the token explicitly. [ADR-090](090-verified-custom-domain-vercel-allowlist.md) (`:18-21`, `:48`) says the same for cross-host apps on verified custom domains. The phase-0 gate keeps `wafflecamp.com` as the custom domain (`docs/plans/waffles-phase-0-gate.md:16`).

### What waffles-admin does today

- `waffles-admin: src/lib/playaos/token.ts:12-25`: `getMemberToken()` builds the cookie-based Supabase client for the **legacy** Waffles project (ref `exampleprojectrefbbb`), validates with `auth.getUser()`, and returns that session's `access_token`.
- `waffles-admin: src/lib/playaos/client.ts:83-122`: `getPlayaos(token)` sends it as `X-PlayaOS-Member-Token` with the org key.
- `services/api/src/middleware/member-auth.ts:67-117` (`memberAuth`) verifies that header with `verifySupabaseJwt` (`packages/auth/src/supabase.ts:177-214`). It accepts only PlayaOS's own issuer (`{PLAYAOS_SUPABASE_URL}/auth/v1`, checked at `:201`), the PlayaOS JWKS, and `aud: "authenticated"` (the default, `:77`). It then resolves the profile from `(API key orgId, sub)`.

A legacy-project JWT fails the issuer and JWKS check, so after the flip every member-bound call returns 401. The visible symptoms, inferred from the code and not tested end to end:

- The auth callback sends every user to `/apply/status`. `getProxyMemberProfile` returns `null` on 401 (`waffles-admin: src/lib/playaos/proxy-member.ts:38`), and `resolveAuthDestination` with no profile and `checkLegacyApplications: false` returns `REDIRECT_PATH_DEFAULT` (`waffles-admin: src/lib/auth/resolve-destination.ts:73-74`; `waffles-admin: src/lib/contracts/login-redirect.ts:80`).
- Users whose legacy JWT carries the `user_role` claim (read at `waffles-admin: src/lib/supabase/middleware.ts:63`, used at `:200`, `:227`) pass the middleware, and then every member-bound `getPlayaos` call on the page 401s.
- Users without a role claim are treated as applicants by the PlayaOS fallback (`waffles-admin: src/lib/supabase/middleware.ts:228-237`) and bounced to `/apply` or `/member/dashboard`. The fallbacks and admin gate span `:213-296`.

### What PlayaOS already has

- **An OAuth 2.1 authorization server.** Supabase Auth's OAuth Server (beta) on the shared PlayaOS project: `supabase/config.toml:366-373` (`[auth.oauth_server] enabled = true`, `authorization_url_path = "/oauth/consent"`, `allow_dynamic_registration = true`). [ADR-055](055-mcp-oauth-resource-server.md) (`:59`) records it as live in production.
- **Endpoints**, under `{PLAYAOS_SUPABASE_URL}/auth/v1/oauth/`: `authorize`, `token`, `userinfo`, `clients/register`. The issuer is `{PLAYAOS_SUPABASE_URL}/auth/v1`. Examples are in `e2e/oauth-consent-flow.mjs:165-224`. These endpoints are **not** on `auth.playaos.app`. `apps/auth` hosts only the consent UI (`apps/auth/src/app/oauth/consent/page.tsx`) and the decision POST (`apps/auth/src/app/api/oauth/decision/route.ts`).
- **Token audience.** Tokens from this server already pass `verifySupabaseJwt` with the default audience; the MCP bearer path accepts them that way (`services/api/src/lib/mcp-oauth-auth.ts:92`).
- **Global-account gate.** The consent page and the decision POST both require `global_accounts.status === "active"` and otherwise bounce back to `/login` (`apps/auth/src/app/oauth/consent/page.tsx:63-67`; `apps/auth/src/app/api/oauth/decision/route.ts:43-48`). Migrated users get an `active` row from the `auth.users` trigger (`supabase/migrations/20260626161100_pla_842_global_accounts_provisioning.sql:56-57`; default `'active'` at `supabase/migrations/20260626075519_pla_841_global_accounts.sql:18`). A suspended or inactive account loops through login with no error message.
- **Grants.** Only `authorization_code` with PKCE S256 and `refresh_token`. Scopes are limited to `openid profile email phone`; there are no custom scopes (ADR-055 `:63`).
- **Client provisioning.** `POST https://auth.playaos.app/api/admin/oauth/clients`, bearer `AUTH_ADMIN_API_TOKEN` (`apps/auth/src/app/api/admin/oauth/clients/route.ts:16-92`). It creates the Supabase OAuth client and an `oauth_clients` row. Confidential clients use `client_secret_post`, and the raw secret is returned exactly once (`apps/auth/src/lib/supabase/oauth-admin.ts:54-186`).
- **Org pinning in claims.** `custom_access_token_hook` (`supabase/migrations/20260725000000_pla961_mcp_personal_oauth_client.sql:67-119`) adds `org_id`, `profile_id` and `profile_role` when the token's `client_id` matches a non-revoked `oauth_clients` row (`supabase_client_id` or `client_id`, `:88-89`) and the user has a profile in that row's org. `memberAuth` uses only `sub` and the key's org, so it works whether or not those claims are present.
- **Precedent.** Platform already provisions a per-org public client and a per-org confidential SDK client (`apps/platform/src/app/orgs/[orgId]/integrations/actions.ts:44-50`; `apps/platform/src/app/orgs/[orgId]/developer/actions.ts:431-438`).

## Decision

Under `PLAYAOS_BACKEND=playaos`, waffles-admin authenticates users by redirecting them to PlayaOS's OAuth server and acting as a **confidential OAuth client**.

- **Authorization code + PKCE (S256), with state.** The server generates both the PKCE verifier and `state`. Nothing token-bearing runs in the browser.
- **Confidential client.** The code exchange happens server-side in waffles-admin and sends `client_id`, `client_secret` (`client_secret_post`) and `code_verifier`.
- **Waffles-owned session cookie.** The PlayaOS access and refresh tokens live in a waffles-admin `httpOnly; Secure; SameSite=Lax` cookie on `wafflecamp.com`, sealed with **authenticated encryption** (AES-256-GCM, or JWE `dir`+`A256GCM`) under a server-only key. A cookie that fails to decrypt is discarded and the user is treated as signed out. waffles-admin refreshes the tokens itself and always persists the rotated refresh token.
- **`getMemberToken()` returns the PlayaOS access token** under `playaos`, and the legacy Supabase access token under `legacy`. Callers of `getPlayaos`, `requirePlayaos*` and `getCurrentMember` are unchanged.
- **Same flag as the rest of the cutover.** Every auth branch (proxy, `start`, `callback`, `logout`, `token.ts`) keys on `globalBackend()` (`waffles-admin: src/lib/playaos/flag.ts:23-25`), as the existing callback (`waffles-admin: src/app/(auth)/auth/callback/route.ts:137`) and middleware (`waffles-admin: src/lib/supabase/middleware.ts:217-219`) already do. They do not use `resolveBackend("session")`, which throws in production on a stray override (`waffles-admin: src/lib/playaos/flag.ts:40-42`). There is no separate auth flag, so auth cannot flip independently of the data.
- **Legacy login is untouched.** Under `legacy`, the existing magic-link, password, Google and Apple flows against the Waffles Supabase project keep working.

Accepted covers the browser sign-in flow described here. The items under "Prerequisites / flip blockers" must be done before `PLAYAOS_BACKEND=playaos` is set in production.

## End-to-end flow

1. An unauthenticated user hits a protected route, or `/login` under `playaos`. waffles-admin redirects them to `GET {APP}/auth/playaos/start?next=<path>`.
2. `start` (route handler):
   - Generates a 32-byte random `state` and a PKCE `code_verifier`, and derives `code_challenge = BASE64URL(SHA256(code_verifier))`.
   - Validates `next`: it is rejected outright if it contains a backslash or a control character, then parsed with `new URL(next, APP)`. It is kept only if the parsed origin equals `{APP}`'s origin, and only `pathname + search + hash` is stored. Prefix checks alone are not enough: `/\\evil.example` starts with `/`, not `//`, has no scheme, and still normalizes to `https://evil.example`. Anything rejected becomes the default destination.
   - Writes `state`, `code_verifier` and `next` into a 10-minute transaction cookie, sealed the same way as the session cookie: `httpOnly; Secure; SameSite=Lax; Path=/auth/playaos`.
   - Responds 302 to:
     ```
     {PLAYAOS_SUPABASE_URL}/auth/v1/oauth/authorize
       ?response_type=code
       &client_id={NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID}
       &redirect_uri={APP}/auth/playaos/callback
       &scope=openid%20profile%20email
       &code_challenge={code_challenge}
       &code_challenge_method=S256
       &state={state}
     ```
3. Supabase hands off to `https://auth.playaos.app/oauth/consent?authorization_id=…`. With no `auth.playaos.app` session, the consent page redirects to `/login` with `return_to` (`apps/auth/src/app/oauth/consent/page.tsx:53-67`). The user signs in with an email passcode, Google, Apple or a password, and lands back on the consent page.
4. Consent. The **first** time, the page shows "Authorize {client name}", the scopes, the signed-in email and the `redirect_uri`, with Approve and Deny. Approve POSTs to `/api/oauth/decision`, which calls `approveAuthorization` and 303-redirects to the client callback (`apps/auth/src/app/api/oauth/decision/route.ts:18-68`). On **later** logins, Supabase returns a `redirect_url` straight away and the page skips the prompt (`apps/auth/src/app/oauth/consent/page.tsx:80-84`; `e2e/oauth-consent-flow.mjs:233-243`).
5. The browser arrives at `GET {APP}/auth/playaos/callback?code=…&state=…`. On `?error=access_denied` (Deny), waffles-admin clears the transaction cookie and shows the login page with a message.
6. `callback` (route handler):
   - Reads and deletes the transaction cookie, and rejects the request unless the query `state` equals the stored `state` (constant-time compare).
   - Exchanges the code with a form-encoded `POST {PLAYAOS_SUPABASE_URL}/auth/v1/oauth/token` carrying `grant_type=authorization_code`, `code`, `redirect_uri` (identical to step 2), `client_id`, `client_secret` and `code_verifier`.
   - Receives `access_token`, `refresh_token` and `expires_in`, plus `id_token` when `openid` is granted.
   - Writes the sealed session cookie `{ access_token, refresh_token, expires_at }`.
   - Picks the destination. A valid existing `auth_redirect` cookie wins, validated by `getValidRedirectUrl` exactly as the legacy callback does (`waffles-admin: src/app/(auth)/auth/callback/route.ts:130-135`; `waffles-admin: src/lib/contracts/login-redirect.ts:220-224`), so cross-app redirects such as camp-list keep working. Otherwise it uses the `next` path from the transaction cookie, or `getProxyMemberProfile(access_token)` (`GET /api/v1/members/me`) and `resolveAuthDestination`, as the current callback does under `playaos` (`waffles-admin: src/app/(auth)/auth/callback/route.ts:137-152`).
7. Later requests go through `waffles-admin: src/proxy.ts` and `updateSession`. Under `playaos`, the proxy:
   - reads the session cookie instead of calling the legacy `getSession()`;
   - refreshes when `expires_at` is within 60 s, with a form-encoded `POST {PLAYAOS_SUPABASE_URL}/auth/v1/oauth/token` carrying `grant_type=refresh_token`, `refresh_token`, `client_id` and `client_secret`;
   - writes the refreshed session (with the **new** refresh token) onto `request.cookies` and forwards the request headers via `NextResponse.next({ request: { headers } })`, as well as onto the response. Server components read request cookies, so a response-only write would leave `getMemberToken()` with the stale token for that request. The legacy `setAll` does the same today (`waffles-admin: src/lib/supabase/middleware.ts:80-86`, `:109-121`);
   - if the refresh fails, writes **no** session-cookie change and redirects to `start`. A successful sign-in callback then overwrites the stale cookie.
8. `getMemberToken()` (server components, server actions) reads the access token from the request cookie. It does not refresh, because server components cannot set cookies. Calls reach PlayaOS as `X-PlayaOS-Member-Token: <PlayaOS access token>`, and `memberAuth` resolves the profile from `(Waffles org key, sub)`.
9. Logout: `POST {APP}/auth/playaos/logout` clears the session cookie and redirects to `/`. See Security considerations for what this does and does not end.

## Changes required in waffles-admin

| Area | File / module | Change |
|---|---|---|
| Env | `src/lib/playaos/env.ts` | Required under `playaos`: public auth origin `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL` and client id `NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID`; server-only `PLAYAOS_CLIENT_SECRET`, `PLAYAOS_OAUTH_REDIRECT_URI`, `PLAYAOS_SESSION_SECRET` (AEAD key). |
| OAuth helpers | new `src/lib/playaos/oauth/` (`pkce.ts`, `session-cookie.ts`, `token-endpoint.ts`) | PKCE and state generation; seal and open the transaction and session cookies with authenticated encryption; `exchangeCode()` and `refresh()` against the token endpoint. Unit-tested with the endpoint mocked. |
| Routes | new `src/app/(auth)/auth/playaos/start/route.ts`, `callback/route.ts`, `logout/route.ts` | Steps 2, 5-6 and 9. The existing `/auth/callback` stays as the legacy callback. |
| Token seam | `src/lib/playaos/token.ts` | `getMemberToken()` branches on `globalBackend()`: `playaos` reads the access token from the request cookie, `legacy` keeps the current code. |
| Middleware | `src/lib/supabase/middleware.ts` (`updateSession`), `src/proxy.ts` | Add `/auth/playaos` to `publicRoutes` (`:128-154`); without it an unauthenticated hit on `/auth/playaos/*` redirects to `/login`, which redirects to `start`, and loops. Under `playaos`: skip the legacy `getSession()`; read, refresh and rewrite the session cookie on both request and response; send unauthenticated users to `/auth/playaos/start`; take the role from the `profile_role` claim when present (routing hint only, see Security) and fall back to the existing `/members/me` probe when absent. |
| Login UI | `src/app/(auth)/login/*` | Under `playaos`, a single "Sign in with PlayaOS" action, or a straight redirect to `start`, in place of the magic-link, password, Google and Apple forms. Forgot-password moves to PlayaOS. The legacy forms stay for `legacy`. |
| Post-auth routing | `src/lib/auth/post-auth.ts` | Pre-existing gap: `resolvePostAuthRedirect` still reads the legacy `profiles` table under `playaos` (`:24`, `:46-50`). It must branch like the callback, or be reached only from the legacy path. |
| Apply | `src/app/(public)/apply/components/apply-google-button.tsx` | Under `playaos`, go through `start` with `next=/apply` instead of the legacy Google OAuth. |
| Bearer, MCP and OAuth-consent surfaces | `src/lib/api/auth.ts`, `api/member/*`, `api/admin/*`, `src/app/api/mcp/route.ts`, `src/app/oauth/consent/page.tsx` | Not solved by the browser flow. See "Mobile, bearer and MCP clients". |
| Runbook | `docs/runbooks/playaos-backend-flip.md` | Add an auth section listing the prerequisites below. |

## Changes and ops required in PlayaOS

1. **Provision the Waffles client** once per environment. A platform operator calls the admin route:

   ```http
   POST https://auth.playaos.app/api/admin/oauth/clients
   Authorization: Bearer <AUTH_ADMIN_API_TOKEN>
   Content-Type: application/json

   {
     "orgId": "<waffles-org-uuid>",
     "label": "WaffleCamp",
     "clientType": "confidential",
     "redirectUris": ["https://wafflecamp.com/auth/playaos/callback"],
     "requiresShortSession": false,
     "clientSecretRef": "vercel:waffles-admin/PLAYAOS_CLIENT_SECRET"
   }
   ```

   The 201 response returns `client.clientId` and `client.clientSecret` **once**. Put them straight into the waffles-admin Vercel project as `NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID` and `PLAYAOS_CLIENT_SECRET`. Do not paste them into tickets or chat, and never commit them. `clientSecretRef` is only a label naming where the secret lives (compare platform's `"SDK_CONFIDENTIAL"`). The route also stores a bcrypt hash of the secret (`apps/auth/src/lib/supabase/oauth-admin.ts:137`). `requiresShortSession` has no effect on Supabase-issued tokens.

2. **Redirect URIs.** Supabase requires exact matches, with no wildcards. Register each callback explicitly:
   - production: `https://wafflecamp.com/auth/playaos/callback`;
   - local development: a **separate** confidential client with `http://localhost:<port>/auth/playaos/callback`;
   - fixed staging hosts. waffles-admin already allowlists `https://preview.wafflecamp.com` and `https://local.wafflecamp.com` as origins (`waffles-admin: src/lib/contracts/login-redirect.ts:181-187`), so `https://preview.wafflecamp.com/auth/playaos/callback` and `https://local.wafflecamp.com/auth/playaos/callback` are the candidates.

   Vercel preview URLs cannot be registered; per-PR previews stay on `legacy`. `app.wafflecamp.com` 308-redirects to the apex (`waffles-admin: src/lib/supabase/middleware.ts:71-78`), so only the apex callback is needed in production. The Supabase Site URL and Redirect URLs allowlist govern redirects to `auth.playaos.app` and email links. Per the Supabase docs they are separate from OAuth client `redirect_uris`, so no `wafflecamp.com` entry should be needed there; confirm in the dashboard.

3. **Harden `memberAuth`.** Today it ignores the token's `client_id` and `org_id` (`services/api/src/middleware/member-auth.ts:85-97`). Dynamic Client Registration is on, so a token minted for any self-registered client works as a member token for anyone with a Waffles profile. Chosen fix: a **DB lookup, independent of the hook**. When a token carries `client_id`, it must match a non-revoked `oauth_clients` row (`supabase_client_id` or `client_id` equal to the claim, `revoked_at IS NULL`) whose `org_id` equals the API key's org; otherwise 403. Tokens without `client_id` (plain sessions) keep working. This follows the intent of portal's PLA-964 check ([ADR-058](058-mcp-oauth-dcr-client-presence-binding.md) `:42`) but not its mechanism: `assertOAuthClientTokenScopedToOrg` (`packages/portal-auth/src/portal.ts:38-43`) compares the hook-injected `org_id` claim, and ported verbatim it would reject every Waffles token if the hook is off in production (Open question 1).

4. **Confirm production auth settings** listed under Open questions.

## Migrated-member first sign-in

The Phase 3 migration (`apps/platform/src/lib/wafw-default-mapping.ts:70-76`, `auth_provisioned`) creates a confirmed PlayaOS `auth.users` row per member that has an email, with `email_confirm: true` and no password or OAuth identity (`apps/platform/src/lib/migration-execute.ts:268-276`). The id is the Waffles auth id. If `createUser` reports a duplicate, the migration resolves it **by email only** (`findAuthUserIdByEmail`, `apps/platform/src/lib/migration-execute.ts:277-285`): a member whose email already exists in PlayaOS is linked to that user, while an id collision under a different email is logged and the member is skipped. The profile is written with `supabase_user_id` equal to the resolved id in the Waffles org (`apps/platform/src/lib/migration-runner.ts:315-319`), so a token for that user resolves in `memberAuth`.

What a migrated member experiences on first sign-in:

- **Email passcode works.** `apps/auth` sends an 8-digit code to existing users only (`apps/auth/src/app/supabase-auth-form.tsx:262-264`, `shouldCreateUser: false`; `otp_length` at `supabase/config.toml:216`). This is the supported first-login path.
- **Their Waffles password does not work.** No hashes are copied, and `apps/auth` has no self-service "set or forgot password" request flow; nothing there calls `resetPasswordForEmail`.
- **Google and Apple may work.** That depends on PlayaOS production provider config and Supabase automatic identity linking to the confirmed same-email user. Neither can be verified from the repo.
- **The consent screen appears once**, reading "Authorize WaffleCamp". There is no first-party skip in code, and [ADR-057](057-mcp-oauth-slice2-camp-admin.md) (`:95`) rejected auto-grant for admin capabilities.
- **Fallback for failed provisioning.** A member whose auth user could not be created or resolved is left out of the id map and the runner skips their profile (`apps/platform/src/lib/migration-execute.ts:243-250`). `POST /api/admin/users/invite` (`apps/auth/src/app/api/admin/users/invite/route.ts`) alone gives them an auth user but no Waffles profile, and `memberAuth` then returns 403 (`services/api/src/middleware/member-auth.ts:95-97`). The fallback is the invite **plus** a re-run of the profiles mapping (or a manual profile insert) so `supabase_user_id` is set in the Waffles org, as the Phase 3 plan requires (`docs/plans/waffles-phase-3-migration-plan.md:79`).

Before the flip, send migrated members a notice saying that sign-in now goes through PlayaOS, to use the emailed code, that passwords were not carried over, and that they will see a one-time "Authorize WaffleCamp" prompt.

Owners and admins whose profile was conflict-ignored during import (for example the org owner's pre-created `super_admin` profile) must be reconciled before the flip, or their imported child rows are missing (`apps/platform/src/lib/migration-runner.ts:732-739`).

## Mobile, bearer and MCP clients

The browser flow does not cover these surfaces, and each authenticates against the **legacy** project today:

- **Mobile and bearer API routes.** `api/member/*` and `api/admin/*` are excluded from the proxy matcher (`waffles-admin: src/proxy.ts:42`) and authenticate with `getAuthenticatedUser` (`waffles-admin: src/lib/api/auth.ts:12-46`), which validates the bearer against the legacy project. Under `playaos` they then forward the same bearer to PlayaOS. No single token passes both checks, so these routes break at the flip whichever token the app sends. That is 50 route files under `api/member` and `api/admin` (36 in `api/member`). Routes such as `whoami` also 401 without the legacy client (`waffles-admin: src/app/api/member/whoami/route.ts:16`).
- **waffles-admin's own MCP server.** `waffles-admin: src/app/api/mcp/route.ts` uses `withMcpAuth` (`waffles-admin: src/lib/mcp/server.ts:45`) and is excluded from the proxy (`waffles-admin: src/proxy.ts:40-42`).
- **waffles-admin's own OAuth consent UI.** `waffles-admin: src/app/oauth/consent/page.tsx` is a public route that does its own `getUser()` against the legacy project (`waffles-admin: src/lib/supabase/middleware.ts:153`).

Direction for mobile is a separate public authorization-code + PKCE client with a native/universal-link callback. The final web cutover amendment retains shipped mobile on its independently verified legacy deployment/API host until that migration is released. Browser and compatible bearer operations use PlayaOS; unsupported mobile-only operations on the PlayaOS web deployment return `LEGACY_MOBILE_HOST_REQUIRED`. The installed binary's real API host, OAuth redirects and required legacy workers must be verified before the web flip. Source example URLs are not evidence. MCP/consent surfaces still require a real swap or explicit retirement. See [ADR-103 implementation amendment](103-waffles-cutover-open-decisions.md#2026-10-08-implementation-amendment).

## Security considerations

- **PKCE.** S256 is always sent, and the verifier never leaves the server. It is bound to the browser by the sealed transaction cookie, so an intercepted code is useless without it. Whether Supabase rejects an authorize request without PKCE is unverified, so waffles-admin does not rely on the server to enforce it.
- **State and callback CSRF.**
  - `state` is single-use and compared in constant time. The transaction cookie is deleted on first use, whether the request succeeds or fails.
  - A callback with no transaction cookie, or a mismatched `state`, is rejected without contacting the token endpoint. This blocks login CSRF.
  - `SameSite=Lax` lets the cookie ride the top-level GET redirect back from `auth.playaos.app`.
  - `next` is validated by parsed origin, not by prefix, and backslashes are rejected (step 2). The `auth_redirect` cookie keeps its existing allowlist validation.
- **Token storage and integrity.**
  - Tokens live only in the sealed cookie on the waffles host. They never reach client JS, `localStorage` or URLs. The client secret and session key are server-only env.
  - The cookie uses authenticated encryption, and any cookie that fails to open is discarded. This matters because the proxy reads the role from the access token without verifying its signature, as the legacy `parseJwt` does (`waffles-admin: src/lib/supabase/middleware.ts:40-68`). Unauthenticated encryption would let a tampered payload forge a role at the proxy gate.
  - The proxy's role read is a routing hint only. `memberAuth` re-derives role and status from the database on every call (`services/api/src/middleware/member-auth.ts:95-113`).
  - `profile_role` is frozen in the token until refresh, up to `jwt_expiry` (3600 s locally, `supabase/config.toml:159`; production unverified), and carries no status. Demotions and inactivations lag at the proxy for that long, though not at the API.
  - The cookie writer must chunk if the sealed payload nears the 4 KB per-cookie limit.
- **Refresh rotation.**
  - Refresh tokens rotate, and the stored one must be replaced on every refresh. Local config sets a 10 s reuse interval (`supabase/config.toml:165-168`); production is unverified.
  - Concurrent requests that refresh at once can race, and an in-flight request cannot see a cookie written by a sibling response. Two rules make this safe:
    - **Production must keep a nonzero refresh-token reuse interval** (prerequisite 7). Within that window Supabase returns the same child refresh token to every request that presents the old one, so racing refreshes all write an equivalent session instead of one of them failing.
    - **A failed refresh never mutates the session cookie.** Each request sees only its own cookie snapshot, so a sibling response's successful `Set-Cookie` is invisible to it. Comparing tokens per request therefore cannot act as a compare-and-set, and a failing response that arrives last would clear a freshly refreshed session. So the proxy refreshes at most once per request, and on failure emits no `Set-Cookie` for the session. It redirects to `start` (or returns 401 for API routes). Only a successful refresh or the sign-in callback writes the session cookie.
  - A stale or revoked session therefore ends in a fresh sign-in through `start`. It is never cleared by a racing request. Explicit logout is the only path that deletes the cookie.
- **Logout and revocation.**
  - Logout calls `POST {PLAYAOS_SUPABASE_URL}/auth/v1/logout?scope=local` with the current access token, best-effort and server-side, then clears the waffles cookie. That ends this session and its refresh token. It deliberately keeps the user's OAuth **grant**, so the next sign-in does not show the consent screen again. It also does not end the separate `auth.playaos.app` browser session, so the next sign-in will likely pass through without a password prompt.
  - Revoking the grant is a separate, explicit action. `supabase.auth.oauth.revokeGrant({ clientId })` (`DELETE {PLAYAOS_SUPABASE_URL}/auth/v1/user/oauth/grants?client_id=…`, auth-js 2.117.2) revokes consent, deletes that client's sessions and invalidates its refresh tokens for the calling user. waffles-admin exposes it as "disconnect PlayaOS" for a member, and operators use it for a single compromised account. It is user-scoped (it needs that user's token), so it is not the fleet-wide kill switch.
  - Access tokens are stateless JWTs and stay valid until expiry (ADR-055 `:82`).
  - Today, revoking the `oauth_clients` row only stops claim injection ([ADR-020](020-supabase-auth-token-claims.md) `:42`). After the `memberAuth` hardening above, revocation also makes `memberAuth` reject that client's tokens, which makes it the cheapest kill switch.
  - Stopping refresh needs the Supabase-side client deleted. There is no rotate or delete path in the repo beyond the provisioning rollback (`apps/auth/src/lib/supabase/oauth-admin.ts:87-101`), so this is a manual admin API call (`DELETE {PLAYAOS_SUPABASE_URL}/auth/v1/admin/oauth/clients/{id}`) or dashboard operation. Whether deletion alone stops refresh is unverified.
  - Incident response: for one account, `revokeGrant` for that user. For the whole client, revoke the `oauth_clients` row (immediate `memberAuth` rejection after the hardening), delete the Supabase client, and flip waffles-admin to `legacy` if needed.
- **Rogue clients.** DCR is enabled and the consent screen shows no verified publisher, so another client can call itself "WaffleCamp". The `memberAuth` `client_id`/org lookup is what stops a token minted by such a client from working against the Waffles org key.
- **Org pinning.** The org comes from the Waffles org key (for `memberAuth`) and the client's `org_id` (for hook claims), never from user input. A user without a Waffles profile gets a valid token, but `memberAuth` returns 403.
- **Beta dependency.** Supabase's OAuth Server is in beta (ADR-055 `:25`, `:35`). Endpoint paths and behaviour are pinned by `e2e/oauth-consent-flow.mjs`, which should be rerun when Supabase changes.

## Prerequisites / flip blockers

Before `PLAYAOS_BACKEND=playaos` in production:

1. `memberAuth` `client_id`/org DB lookup shipped in PlayaOS (change 3). **Done**: PLA-1381, `isOAuthClientBoundToOrg` in `packages/db/src/queries/oauth-clients.ts`.
2. Waffles confidential client registered for `https://wafflecamp.com/auth/playaos/callback`. **Done 2026-10-08**: the existing "Camp portal SDK" client (wafflecamp org) was reused and the URI added on Supabase and in `oauth_clients`. waffles-admin Vercel env per its runbook: `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL`, `NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID`, `PLAYAOS_CLIENT_SECRET`, `PLAYAOS_OAUTH_REDIRECT_URI`, `PLAYAOS_SESSION_SECRET`.
3. Production redirect URI registered, and the full flow rehearsed on a fixed staging host.
4. waffles-admin browser flow shipped: routes, `/auth/playaos` in `publicRoutes`, request-cookie refresh, sealed cookies, `post-auth.ts` branch, apply button, login UI.
5. Mobile and bearer routes (`api/member/*`, `api/admin/*`) migrated to PlayaOS tokens, with the app release ordered ahead of the flip.
6. waffles-admin `api/mcp` and `/oauth/consent` migrated or retired.
7. Production auth settings confirmed (Open questions 1, 2 and 6), including a **nonzero refresh-token reuse interval**, which the concurrent-refresh rule depends on.
8. Failed-provisioning members and conflict-ignored owner/admin profiles reconciled.
9. Member notice sent.
10. Auth section added to `waffles-admin: docs/runbooks/playaos-backend-flip.md`.

## Rationale

**Redirect over shared cookie.** The cookie cannot cross registrable domains, and moving waffles-admin onto a `.playaos.app` host gives up the `wafflecamp.com` product domain the phase-0 gate kept. A redirect handoff is the standard way to carry identity across domains, and PlayaOS already runs the server for it.

**Reuse the existing authorization server rather than build a handoff.** Supabase's OAuth Server already issues Supabase JWTs with PlayaOS's issuer, which is what `memberAuth` verifies. No new token type or verifier is needed for the browser path, apart from the `client_id` hardening.

**Confidential over public.** waffles-admin has a server, so the code exchange and refresh can happen where the secret and tokens never touch the browser. A public browser client would put the refresh token in JS-reachable storage.

**Gate on the existing flag.** Auth and data must move together: a PlayaOS token is useless against legacy data, and a legacy token is rejected by PlayaOS. Reusing `globalBackend()` keeps the flip atomic and reversible, matching ADR-095.

**DB lookup over claim check for `memberAuth`.** It holds whether or not the access-token hook is enabled in production, and it makes row revocation an immediate kill switch.

### Rejected

- **Share the `.playaos.app` session cookie**, by serving waffles-admin from a `*.playaos.app` subdomain or putting a PlayaOS cookie domain on `wafflecamp.com`. The first abandons the custom domain. The second is impossible: browsers will not let one site set or read another registrable domain's cookies.
- **Keep the legacy Waffles Supabase JWT and have PlayaOS trust it.** This adds the legacy issuer and JWKS (`nxzy…`, or the `auth.wafflecamp.com` custom domain; which one is unverified) as a second trusted issuer in `verifySupabaseJwt`, and maps legacy `sub` to PlayaOS profiles. It keeps the legacy auth project alive indefinitely, widens PlayaOS's trust boundary to a second identity provider, needs an id map wherever migration did not preserve the auth id, and contradicts the point of the migration.
- **Token exchange through the in-house `/c/{slug}/login` flow** (`apps/auth/src/app/api/auth/v1/exchange/route.ts`). It has no consent screen and is org-pinned. But it issues PlayaOS ES256 tokens (`iss https://auth.playaos.app`, `aud = orgId`, `sub = profileId`; `apps/auth/src/lib/jwt.ts:14`, `:21`, `:29-32`) that `/api/v1` `memberAuth` does not accept; only embed routes and the auth app's userinfo verify them. Adopting it would mean a second verifier and identity shape on `/api/v1`.
- **waffles-admin talks to PlayaOS Supabase Auth directly** (its own passcode, Google and Apple forms against the PlayaOS project, with cookies on `wafflecamp.com`). It avoids the consent prompt but duplicates the login surface `auth.playaos.app` owns, requires `wafflecamp.com` in PlayaOS's Supabase redirect allowlist and provider configs, and couples waffles-admin to PlayaOS auth internals.

## Consequences

### Good

- `getMemberToken()` stays the single seam. Roughly 300 call-site lines need no change (317 non-test lines in waffles-admin `src` match `getPlayaos(`, `requirePlayaos*(` or `getCurrentMember(` on `origin/main`).
- Tokens are native PlayaOS Supabase JWTs, so `memberAuth`, `/members/me` and RLS behave as for any PlayaOS session.
- Login, passcode delivery, social providers and account recovery live in one place (`auth.playaos.app`) once the flag flips. The legacy Waffles auth project remains while shipped mobile or retained jobs depend on it; retirement follows a separate verified migration.
- Rollback is the same single flag flip as the rest of the cutover.

### Bad / Risks

- **One-time consent prompt** for every user; no first-party skip exists.
- **Passwords do not carry over.** Expect support load, more so without the member notice.
- **Mobile, bearer routes, MCP and the waffles consent UI break at the flip** unless their separate work lands first.
- **The beta authorization server** is on the critical login path for Waffles.
- **Logout ends the waffles session and its refresh token but keeps the grant**, and an already-issued access token stays valid until it expires.
- **Proxy role lag.** `profile_role` in the token trails demotions until refresh; only the API is authoritative.
- **Exact-match redirect URIs** mean per-PR previews cannot use the PlayaOS login; they stay on `legacy`.
- **Two login stacks** exist in waffles-admin until the legacy half is deleted, as with every ADR-095 domain.
- **The flip also depends on a PlayaOS change** (`memberAuth` lookup) and on ops steps (client provisioning, env, runbook).

## Open questions

1. Is `custom_access_token_hook` enabled on the production PlayaOS project? Locally it is commented out (`supabase/config.toml:277-279`). If it is off, tokens lack `profile_role`, and the proxy always uses the `/members/me` fallback. `memberAuth` and the chosen hardening are unaffected.
2. What are the production `jwt_expiry` and refresh-token rotation and reuse-interval settings?
3. Does Supabase's OAuth Server reject authorize requests without `code_challenge`?
4. Is there any supported way to pre-approve consent for a first-party client? Nothing was found in the repo or the Supabase docs.
5. Grant revocation is settled (`revokeGrant`, above). Still unverified: that `/auth/v1/logout?scope=local` accepts an OAuth-issued access token and revokes only that session's refresh token, and that deleting the Supabase OAuth client stops refresh for every user.
6. Are Google and Apple configured on the production PlayaOS project, and is automatic identity linking on, so migrated social-login members can use those buttons?
7. Mobile: how do native Apple and Google sign-in map onto a public PKCE client, and what is the release ordering relative to the flip?
8. Should `apps/auth` add a "set or forgot password" request flow for migrated members who prefer passwords?
9. Which of `preview.wafflecamp.com` and `local.wafflecamp.com` gets a registered redirect URI for rehearsal off localhost?
10. Where does the one-time client secret live long-term beyond Vercel env? `clientSecretRef` is a label only.
11. Are waffles-admin's own MCP server and OAuth consent UI migrated to PlayaOS tokens or retired at the flip?

## Files

waffles-admin (to change):

- `src/lib/playaos/env.ts`, `src/lib/playaos/token.ts`
- new `src/lib/playaos/oauth/pkce.ts`, `session-cookie.ts`, `token-endpoint.ts`
- new `src/app/(auth)/auth/playaos/start/route.ts`, `callback/route.ts`, `logout/route.ts`
- `src/lib/supabase/middleware.ts`, `src/proxy.ts`
- `src/app/(auth)/login/*`, `src/lib/auth/post-auth.ts`
- `src/app/(public)/apply/components/apply-google-button.tsx`
- `src/lib/api/auth.ts`, `src/app/api/member/*`, `src/app/api/admin/*`, `src/app/api/mcp/route.ts`, `src/app/oauth/consent/page.tsx`
- `docs/runbooks/playaos-backend-flip.md`

PlayaOS (to change):

- `services/api/src/middleware/member-auth.ts` (`client_id`/org lookup)

## Related

- [ADR-095: waffles-admin's PlayaOS backend facade](095-waffles-playaos-facade.md)
- [ADR-101: Preserve workflows across the Waffles backend cutover](101-waffles-cutover-compatibility.md)
- [ADR-086: Member-scoped API calls carry the member's JWT](086-api-member-token-alongside-org-key.md)
- [ADR-090: Verified custom domains](090-verified-custom-domain-vercel-allowlist.md)
- [ADR-055: MCP OAuth resource server](055-mcp-oauth-resource-server.md), [ADR-057: no auto-grant](057-mcp-oauth-slice2-camp-admin.md), [ADR-058: DCR and the PLA-964 org check](058-mcp-oauth-dcr-client-presence-binding.md)
- [ADR-019: Supabase OAuth client provisioning](019-supabase-oauth-client-provisioning.md), [ADR-020: Supabase auth token claims](020-supabase-auth-token-claims.md)
- PlayaOS PR #2132 (merged); waffles-admin #645 (merged)
- waffles-admin `docs/runbooks/playaos-backend-flip.md`
