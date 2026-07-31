# 055. MCP OAuth resource-server for account-scoped tools

**Status:** Accepted (gate 1b DCR-off + fixed-client binding amended by [ADR-058](058-mcp-oauth-dcr-client-presence-binding.md))

**Date:** 2026-07-25

> **⚠️ Superseded in part by [ADR-058](058-mcp-oauth-dcr-client-presence-binding.md).** Sections below describing **DCR disabled** (gate 1b) and the **fixed-client audience binding** (`claims.client_id === MCP_PERSONAL_CLIENT_ID`, blocker #3/#4, and the "Resolution (Slice 1 — as built)" items #4–#6 about the pinned `mcp_personal` client + `MCP_PERSONAL_CLIENT_ID`) are **historical**. As shipped: DCR is **enabled** and `/mcp` binds on **client-presence** (any OAuth token with a `client_id`; session tokens rejected; `sub`-scoped). For current binding + ops, follow ADR-058, not the pinned-client instructions here.
>
> **Anonymous access superseded by [ADR-062](062-account-required-public-mcp.md).**
> `/mcp` now requires OAuth or a personal key before initialization; the
> optional-auth boundary in Decision #7 is historical.

## Context

[ADR-043](043-public-mcp-transport.md) established the public MCP server at `/mcp` (`services/api/app/mcp/route.ts`, via `mcp-handler`) as **stateless + anonymous** — gift-layer read tools, no API key. The route has since gained three public **write** tools (M6.8) that require a personal `pk_user_*` bearer (`registerPublicWriteTools` + `withMcpAuth`/`verifyPkUserToken`) — the current `/mcp` implementation, not part of ADR-043's anonymous-only decision.

That `pk_user_*` bearer works for the CLI, but **not for hosted agents**. ChatGPT, Claude, and VS Code MCP connectors accept only **no auth** or **OAuth 2.1** — never a static API key. So the write tools are unreachable from those hosts, and any account-scoped feature — persisted personal data (my listings, my packing list) and eventually camp-admin data — requires the MCP to authenticate the connected user via OAuth.

### What actually exists (two workstreams, not one thin add-on)

An independent review corrected an earlier over-optimistic framing. The honest picture:

- **Resource-server SDK surface — present (~80% there).** `mcp-handler@1.1.0` exports `protectedResourceHandler` / `generateProtectedResourceMetadata` / `metadataCorsOptionsRequestHandler`, and `withMcpAuth` accepts a custom token verifier returning `AuthInfo` (with `scopes`). The write tools already key on `authInfo.extra.supabaseUserId`; the RLS path is already `sub`-scoped.
- **Token verification primitive — present.** `verifySupabaseJwt` (`packages/auth/src/supabase.ts`) validates issuer + signature + `aud`, caches JWKS (5-min TTL + kid-miss refresh), and accepts ES256/RS256/EdDSA.
- **Authorization-Server side — NOT ready (greenfield).** The Supabase OAuth 2.1 Server is a **beta feature that is currently DISABLED**: `supabase/config.toml` sets `[auth.oauth_server] enabled = false` and `allow_dynamic_registration = false`, and `supabase config push` ships that to prod. It is *not* "already running."
- The `apps/auth` `embed/authorize` page and `api/auth/v1/userinfo` route are the **in-house embed camp-key IdP** (custom ES256 `issuePlayaOSToken`, org-scoped) — **not** Supabase OAuth surfaces and not reusable here. Supabase's OAuth Server requires the app to build its own consent UI at `authorization_url_path` (`config.toml`, `/oauth/consent`); no such route exists yet.

So the work splits into **(A)** the resource server (~80% there) and **(B)** authorization-server enablement + a consent UI + the audience/scope/org-scoping story (**greenfield**).

## Decision (Slice 1 — gift-layer personal account)

Make `/mcp` an OAuth 2.1 Resource Server over Supabase-issued tokens, scoped to the gift-layer personal account. Camp-admin is out of scope (Slice 2). The following are **hard requirements** — several surfaced during review as things the first draft wrongly treated as free reuse.

1. **De-risk first, in order — each is an acceptance criterion, not an implementation detail:**
   - **(a) Enable the Supabase OAuth Server** (`config.toml enabled=true`) and validate its discovery / authorize / token / OIDC-userinfo endpoints against the prod project. It is beta — treat availability as a risk.
   - **(b) Client registration = pre-provisioned single MCP client by default (NOT DCR).** DCR (`allow_dynamic_registration`) is a **security decision, not just UX**: the Supabase AS is shared by `auth.playaos.app`, portal, platform, and api (one project), so open DCR widens the redirect-URI attack surface **org-wide**. If DCR is pursued, gate it behind a redirect-URI-allowlist review as a separate decision.
   - **(c) Custom scopes.** Verify Supabase OAuth Server can register/issue/enforce custom `mcp:read`/`mcp:write` scopes reflected in the access token. Provisioning sends no scopes today and no code reads a scope claim; this likely needs the ADR-020 Custom Access Token Hook. If unsupported, the scope-based mitigation collapses — consent + short TTL + blast-radius cap become the only controls.

2. **Serve `/.well-known/oauth-protected-resource`** (PRM) advertising the Supabase AS via `mcp-handler`'s `protectedResourceHandler`. **Add CORS** on the well-known route (ADR-043 left `/mcp` CORS-less; browser-context discovery needs it).

3. **Token acceptance MUST be resource-bound (audience binding) — blocker.** `verifySupabaseJwt` verifies the JWT signature + issuer (and restricts allowed algs), but the audience it accepts is the **generic** Supabase value (`aud="authenticated"`) — not resource-bound. That same `aud`/`iss` is carried by **every** Supabase token for the project (portal/platform session cookies, embed exchanges, tokens minted for any other OAuth client). Accepting those as-is is a **confused-deputy / token-passthrough hole** — a token minted anywhere replays against `/mcp`. Per RFC 8707 the RS MUST reject tokens not bound to it. Slice 1 requires **either** (a) `claims.client_id == the pre-provisioned MCP client` (`verifySupabaseJwt` already surfaces `client_id`; reject when absent/mismatched), **or** (b) a resource/`aud` claim scoped to `https://<api>/mcp` (stamped via the ADR-020 hook) and verified. A bare `aud=authenticated` session token MUST be rejected.

4. **Resolve the personal-account vs org-scoped-client conflict — structural blocker.** ADR-019 provisioning requires `orgId NOT NULL`, and the ADR-020 Custom Access Token Hook injects `org_id`/`profile` by `client_id → oauth_clients.org_id`. A token from a pre-provisioned MCP client would therefore arrive **org-scoped** (or be rejected for a user with no profile in that org) — contradicting Slice 1's org-less gift-layer account and `buildPublicRlsToken` (`org_id: ''`). Slice 1 must pick one before building tools: (a) a dedicated **personal, nullable-org "MCP" client kind** the hook does not org-inject, (b) a DCR path that bypasses the `oauth_clients` org-mapping, or (c) accept the injected org and re-scope Slice 1.

5. **Verify Supabase access tokens in `withMcpAuth`**, reusing `verifySupabaseJwt` (with the audience binding of #3) + `sub → supabaseUserId`. Resolve the account via `public-account-auth.ts`; put it on `authInfo.extra.supabaseUserId` (same shape as the current `pk_user_` path, so tools are unchanged). Token-type routing (`pk_user_` vs Supabase JWT) is by prefix/issuer **before** verification — verification stays the sole authority. `/mcp` trusts Supabase JWKS rotation across ES256/RS256/EdDSA.

6. **Per-tool scope enforcement lives in each tool, not the transport — blocker.** `withMcpAuth`'s `requiredScopes` is checked **once per HTTP request** (handler-global), but an MCP session multiplexes read + write over one POST, making a request-level gate all-or-nothing. Each **write** tool MUST assert `mcp:write` from `authInfo.scopes` inside its handler (mirror the private-MCP `withScope()` in `packages/mcp/src/auth.ts`), returning insufficient-scope otherwise. (Today the write tools check **no scopes** at all — only presence of `supabaseUserId` — so once OAuth introduces read-only scopes, an `mcp:read` token would still reach `playaos_create_listing` unless each tool enforces `mcp:write`. That must change.)

7. **Anonymous boundary is fail-closed + guarded.** `withMcpAuth` stays `required: false` so public reads still work tokenless, but every account-scoped tool MUST fail-closed on missing `authInfo` **and** assert its scope in-handler. Use a **shared wrapper** so the guard can't be forgotten per-tool. Define the discovery handshake: with `required:false`, account tools emit the `401 + WWW-Authenticate: resource_metadata` challenge (or discovery is driven purely by the PRM well-known doc), so a host with a bad/absent token re-auths instead of silently getting anonymous results.

8. **New tools:** read-scoped `playaos_my_listings`, `playaos_my_packing_list` (as the OAuth user; matching the registered `playaos_*` tool-ID convention). Slice-1 writes stay **gift-layer only** (`playaos_create_listing`, `playaos_vote_packing_item`, `playaos_add_packing_item`) — no `/api/v1` camp mutations.

9. **Tests:** PRM route; token verification (valid / expired / wrong-issuer / **wrong-audience or other-client** rejected); a read-only token rejected by **every** write tool; anonymous fallback; a fail-closed enumeration over all account tools.

## Resolution (Slice 1 — as built)

How each de-risk gate and blocker above landed once the Supabase OAuth Server was validated on prod:

1. **OAuth Server is LIVE (gate 1a done).** The beta AS is enabled on the prod project — discovery (`/auth/v1/.well-known/oauth-authorization-server`), authorize, token, and OIDC-userinfo respond. The earlier `config.toml enabled=false` reflected a stale local config, not prod.

2. **Org-less client — Option A (blocker #4).** Migration `20260725000000_pla961_mcp_personal_oauth_client.sql` adds a dedicated **`type = 'mcp_personal'`** client kind to `oauth_clients`: secret-less (like `public`) and permitted to carry a **null `org_id`** (guarded by `oauth_clients_personal_org_check` so every *other* kind still requires an org). The ADR-020 `custom_access_token_hook` now looks up `client_type` and **short-circuits (`RETURN event`) for `mcp_personal`** — no org/profile claims injected — so the token stays org-less, matching `buildPublicRlsToken(org_id: '')`. The ADR-019 provisioner + admin route (`apps/auth`) gained `clientType`/nullable-`orgId` support to mint it.

3. **Scopes — collapse model (gates 1c, blocker #6).** The Supabase OAuth Server does **not** support custom `mcp:read`/`mcp:write` scopes (it advertises only `openid profile email phone`), so the scope *split* is unbuildable on the beta server. Slice 1 **collapses** to a single write-capable personal grant: `/mcp` grants a verified personal OAuth token `public:write` (the same scope the `pk_user_*` path issues). Per-tool enforcement from #6 is retained — write tools funnel through `withAccountWrite` (asserts `public:write` in-handler); read tools use `withAccount` (account required, no scope). A read/write split is deferred until the AS can issue custom scopes (revisit in Slice 2).

4. **Audience binding — option (a) (blocker #3).** `verifyMcpBearer` accepts a Supabase JWT only when `claims.client_id === MCP_PERSONAL_CLIENT_ID` (the provisioned `mcp_personal` client). Absent/mismatched `client_id` — including a bare `aud=authenticated` session token, or a token minted for any other OAuth client — is rejected. `client_id` is native in OAuth-token claims (proven by the ADR-020 hook reading it), so no `aud`-stamping hook is needed.

5. **DCR MUST remain disabled — ops invariant (gate 1b).** Dynamic Client Registration (`/auth/v1/oauth/clients/register`, `allow_dynamic_registration`) MUST be **disabled** on the shared Supabase AS: it is shared org-wide, so open DCR would widen the redirect-URI attack surface for every project on the project ref, and it is used **nowhere** in-repo (all clients are pre-provisioned via the ADR-019 admin route). Verify it stays off — the discovery document must not advertise a `registration_endpoint`, and `POST /oauth/clients/register` must return 403. (Verified disabled on prod 2026-07-25.)

6. **One-time provisioning + config.** The single org-less `mcp_personal` client is provisioned once via `POST apps/auth /api/admin/oauth/clients` (secret-key gated) with the ChatGPT/Claude connector redirect URIs; its returned `client_id` is set as **`MCP_PERSONAL_CLIENT_ID`** on the `playa-os-api` Vercel project. Without that env var `/mcp` fails closed on the OAuth path (the `pk_user_*` path is unaffected).

## Considered and rejected

- **Keep `pk_user_*` + document a manual "paste key" connect flow (status quo).** Lowest cost, no new surface. Rejected: ChatGPT/Claude connectors don't accept static keys, so it can't reach hosted agents at all — the entire goal.
- **Stand up a dedicated authorization server / token-exchange** instead of a bare RS on Supabase-issued tokens. Rejected for Slice 1 as heavier; Supabase already provides an AS once enabled. Revisit only if the audience/scope/org-scoping constraints prove unworkable on Supabase's beta server.
- **Defer until the MCP auth spec stabilizes.** Rejected: the RS-side requirements (PRM, audience binding, scopes) are stable enough to build now, and Slice 1 is deliberately small + gift-layer-only to limit exposure to spec churn.

## Consequences

- **+** Unlocks authenticated MCP in every OAuth-capable host without users pasting keys — the "operate your camp from an AI agent" surface.
- **+** Resource-server side reuses in-prod primitives (`mcp-handler` PRM, `verifySupabaseJwt` + JWKS cache, write tools already keyed on `supabaseUserId`, RLS already `sub`-scoped).
- **−** **AS/consent/audience/scope side is greenfield:** enabling the beta OAuth Server, building the `/oauth/consent` UI, a Custom Access Token Hook for audience + custom scopes, and resolving the org-scoping mismatch materially exceed "a few account tools."
- **−** **Token revocation gap.** Unlike `pk_user_` keys (revocation checked per request via `verifyPublicApiKey`), a stateless JWT verifier **cannot revoke a leaked/compromised access token before expiry** — a regression from `pk_user` for exactly the write blast-radius this ADR worries about. Short access-token TTL is the only mitigation (pin + document it); note hosted connectors persist **refresh** tokens, so the effective grant is long-lived regardless.
- **−** **Prompt-injection is not neutralized by the listed controls.** Consent is one-time authorization (not per-write confirmation); short access-token TTL is cosmetic against a persisted refresh grant; audit is detective. The only real containment in Slice 1 is the **gift-layer blast-radius cap** — stated plainly. Genuine controls worth citing: writes are low-severity (public marketplace posts / packing votes), `playaos_create_listing` binds `replyEmail` to the account email (limits exfiltration), and a **per-account write rate-limit** should be added (today `checkMcpRateLimit` is IP-keyed only). Defer any higher-value write until per-action confirmation exists.
- **−** **Rate-limit sharing.** `checkMcpRateLimit` is IP-keyed, per-instance (60/60s). Authenticated agents behind shared ChatGPT/Claude egress IPs share one bucket, and authed traffic isn't separated from anonymous — revisit (per-account keying / Redis) if abuse warrants.
- **−** **Multi-account** posture unspecified (one grant per host / account switching) — define in Slice 1.
- **−** Statelessness retained: verification is per-request; JWKS already cached — no session store. `/mcp` will accept ES256/RS256/EdDSA and rely on Supabase JWKS rotation.
- **−** Camp-admin (`/api/v1`, org-scoped, CASL, org selection) is deferred to **Slice 2** (separate ADR) to keep this slice small.

## Cross-references

ADR-043 (public MCP transport + anonymous posture), ADR-019 (Supabase OAuth client provisioning), ADR-018 (Supabase Auth account source), ADR-020 (auth token claims / access-token hook), ADR-013 (Drizzle RLS enforcement).
