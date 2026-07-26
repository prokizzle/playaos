# 057. MCP OAuth Slice 2 — camp-admin, org-scoped tools

**Status:** Proposed (skeleton — open questions, not yet decided)

**Date:** 2026-07-25

## Context

[ADR-055](055-mcp-oauth-resource-server.md) makes `/mcp` an OAuth 2.1 Resource Server over Supabase-issued tokens for the **org-less gift-layer personal account** (Slice 1). It deliberately scopes out camp-admin and records the reason: camp-admin means org-scoped `/api/v1` mutations, CASL abilities, org selection, and a real consent UI — materially more than "a few account tools." ADR-055 §"Consequences" defers all of it to **Slice 2, a separate ADR** (this one).

Slice 1 carries three simplifications that Slice 2 must revisit:

- **Org-less by construction.** Slice 1 introduces a dedicated personal, nullable-org OAuth client kind — named `mcp_personal` in [ADR-055](055-mcp-oauth-resource-server.md), pending that slice landing — which carries `org_id = NULL`; the ADR-020 `custom_access_token_hook` *short-circuits* for it (no org/profile claims injected). Camp-admin is the opposite — every tool needs an org and a profile-in-that-org. (Later mentions use the `mcp_personal` shorthand for that kind; it may change if Slice 1's identifier does.)
- **Collapse scope model.** Supabase's OAuth Server advertises only `openid profile email phone` (no custom `mcp:*` scopes), so Slice 1 grants a single write-capable `public:write`. Camp-admin needs authorization by **role** (member vs admin vs super_admin) and by **action** (read vs mutate), which the AS cannot express as scopes.
- **Single shared public client.** One `mcp_personal` client for all users; `client_id` identifies the app, `sub` identifies the user. Camp-admin adds a third axis — **which org** the user is acting for.

## Open questions (resolve before building)

Each is a decision the skeleton exists to force; none are settled.

1. **Org binding — where does the org come from?** A camp-admin token must carry (or resolve to) an org. Candidate approaches:
   - **(a) Per-org OAuth client.** Provision one `oauth_clients` row per camp (ADR-019 already supports org-scoped clients); the ADR-020 hook injects `org_id`/`profile_id`/`profile_role` by `client_id → org`. Clean org isolation, but every camp needs its own connector registration + redirect URIs, and a user in N camps manages N connections.
   - **(b) One client + org selection.** Reuse the single shared client; resolve org at tool-call time via an explicit `select_org` handshake or a per-connection org parameter. Fewer registrations; but the token itself is org-ambiguous, so RLS/CASL must be driven by a tool argument (attack surface — a compromised session could target any of the user's orgs).
   - **(c) Org-in-token via a custom claim.** Stamp `org_id` into the access token through the hook keyed on something other than a per-org client (e.g. a default-org profile, or a consent-time org choice). Requires the AS to let the app influence claims at authorize time.

2. **Multi-camp users.** A user with a profile in several camps — one grant per camp (approach 1a), a switchable active-org (1b/1c), or multiple simultaneous grants? Define the account-switching UX and how a host (ChatGPT/Claude) surfaces it.

3. **Consent UI.** Supabase's OAuth Server requires the app to serve consent at `authorization_url_path` (`config.toml`, e.g. `/oauth/consent`) — **no such route exists.** Slice 2 must build it in `apps/auth`, including showing which org + which capabilities are being granted.

4. **Authorization model (no custom scopes).** Since the AS can't issue `mcp:*` scopes, enforce authorization **in-tool via CASL** using the `profile_role` claim (already injected by the ADR-020 hook for org-scoped clients) + the org context — mirror the `/api/v1` CASL path so the MCP tools are thin adapters over `@playa-os/portal-data`, not a parallel authz story. Confirm the hook injects `profile_role` for whichever client model question 1 picks.

5. **Audience binding + confused-deputy (carry-over from ADR-055 §3).** Same `client_id`-match requirement, but the client is now org-scoped (1a) or org-ambiguous (1b). Re-verify a token minted for camp A can't act on camp B, and that a portal/platform session token is still rejected.

6. **Tool surface — minimal Slice-2 set.** Which camp-admin `/api/v1` operations ship first? Bias to low-blast-radius reads before mutations (e.g. `list_members`, `list_shifts` before `approve_member`), and gate any high-severity mutation behind per-action confirmation (ADR-055 flagged consent ≠ per-write confirmation).

7. **Revocation gap (carry-over).** Stateless JWT verification can't revoke a leaked admin token before expiry — worse blast radius than gift-layer. Pin a short access-token TTL and document it; consider whether admin tools warrant a stateful check (per-request profile/role lookup) despite the latency.

## Considered and rejected (preliminary)

- **Extend Slice 1's org-less client to carry an org.** Rejected: ADR-055 (blocker #4) defines the personal MCP client kind as org-less precisely to keep it separate from org-scoped clients; overloading it reintroduces exactly the personal-vs-org conflict that decision resolved. (Slice 1 enforces the org-less invariant with a DB CHECK; ADR-055 owns the exact name.)
- **Reuse the in-house embed camp-key IdP** (`apps/auth embed/authorize`, `issuePlayaOSToken`). Rejected for the same reason as Slice 1: it is not a Supabase OAuth surface and hosted MCP connectors speak OAuth to the Supabase AS, not the embed IdP.
- **Skip consent UI, auto-grant.** Rejected: org-admin capabilities are high-trust; explicit consent showing org + capabilities is a hard requirement.

## Consequences (anticipated)

- **+** Unlocks "operate your camp from an AI agent" — the actual product goal behind the MCP OAuth work.
- **−** Consent UI + org-scoping + CASL-in-tool are net-new; larger than Slice 1.
- **−** Revocation gap widens with admin capabilities; TTL is the only cheap mitigation.
- **−** Per-org-client (1a) multiplies connector registrations; one-client (1b/1c) concentrates risk on org-selection correctness. The choice in question 1 dominates the slice's complexity and security posture.

## Cross-references

ADR-055 (Slice 1 — gift-layer resource server), ADR-019 (Supabase OAuth client provisioning — org-scoped clients), ADR-020 (access-token hook — org/profile/role claim injection), ADR-054 (REST `/api/v1` canonical), ADR-013 (Drizzle RLS enforcement). PlayaOS CASL abilities: `@playa-os/casl` (`buildOrgAbility`); camp-admin domain logic: `@playa-os/portal-data`.
