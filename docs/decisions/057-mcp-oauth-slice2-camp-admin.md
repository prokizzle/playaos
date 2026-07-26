# 057. MCP OAuth Slice 2 — camp-admin, org-scoped tools

**Status:** Accepted (org-binding = one client + per-call org selection; build tracked under PLA-963)

**Date:** 2026-07-25

## Context

[ADR-055](055-mcp-oauth-resource-server.md) makes `/mcp` an OAuth 2.1 Resource Server over Supabase-issued tokens for the **org-less gift-layer personal account** (Slice 1). It deliberately scopes out camp-admin and records the reason: camp-admin means org-scoped `/api/v1` mutations, CASL abilities, org selection, and a real consent UI — materially more than "a few account tools." ADR-055 §"Consequences" defers all of it to **Slice 2, a separate ADR** (this one).

Slice 1 carries three simplifications that Slice 2 must revisit:

- **Org-less by construction.** Slice 1 introduces a dedicated personal, nullable-org OAuth client kind — named `mcp_personal` in [ADR-055](055-mcp-oauth-resource-server.md), pending that slice landing — which carries `org_id = NULL`; the ADR-020 `custom_access_token_hook` *short-circuits* for it (no org/profile claims injected). Camp-admin is the opposite — every tool needs an org and a profile-in-that-org. (Later mentions use the `mcp_personal` shorthand for that kind; it may change if Slice 1's identifier does.)
- **Collapse scope model.** Supabase's OAuth Server advertises only `openid profile email phone` (no custom `mcp:*` scopes), so Slice 1 grants a single write-capable `public:write`. Camp-admin needs authorization by **role** (member vs admin vs super_admin) and by **action** (read vs mutate), which the AS cannot express as scopes.
- **Single shared public client.** One `mcp_personal` client for all users; `client_id` identifies the app, `sub` identifies the user. Camp-admin adds a third axis — **which org** the user is acting for.

## Open questions (resolve before building)

> **Resolved — see the "Decision (org binding resolved)" section below**, which
> supersedes this list. Q1 is settled (one client + per-call org selection),
> and Q2–Q7 follow from it. This section is retained as the framing that forced
> the decision.

Each is a decision the skeleton existed to force.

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

## Decision (org binding resolved)

**Q1 → one shared client + per-call org selection.** Slice 2 reuses the **same
org-less OAuth token** as the gift-layer ([ADR-058](058-mcp-oauth-dcr-client-presence-binding.md) client-presence binding) — no
per-org clients, no org claim in the token. Because the hosted MCP transport is
**stateless** (no session to hold an "active org"), org selection is a **per-call
argument**, not a server-side mode:

- Every camp-admin tool takes an explicit **`orgSlug`** argument.
- A discovery tool — **`playaos_my_camps`** — lists the camps the caller (`sub`)
  has a profile in, so the agent knows what it can pass.

This resolves the dependent questions:

- **Q2 (multi-camp).** No account switching / multiple grants — a single token
  acts on any camp the user belongs to; the agent picks per call.
- **Q3 (consent UI).** Already shipped in Slice 1 (the `apps/auth` app's
  `/oauth/consent` route, PLA-961). The token is org-less, so there is **no
  per-org consent** — org
  authorization happens in-tool (below), not at the AS.
- **Q4 (authz, no custom scopes).** The org-less token carries **no
  `profile_role` claim** (the ADR-020 hook injects org/role only for org-scoped
  clients, which this isn't). So each tool **looks up the caller's profile in
  the `orgSlug` org by `(supabaseUserId = sub, orgId)`**, derives the role, and
  builds CASL from it — mirroring the `/api/v1` path over `@playa-os/portal-data`.
  Authz is a per-call DB lookup, not a claim read.
- **Q5 (confused-deputy).** The per-call membership lookup **is** the org gate: a
  token can only act on orgs where the caller has a profile; there is no
  cross-org replay because org is never trusted from the token. Portal/platform
  still reject org-less tokens (PLA-964).
- **Q7 (revocation).** Because authz is a per-request profile+role lookup, a
  revoked/removed profile (or downgraded role) fails the gate immediately — this
  **narrows** the stateless-revocation gap for admin tools (better than the gift
  layer's pure `sub`-scoping). It does **not** fully close it: a stolen token
  stays usable until expiry for as long as the user remains authorized in the
  target org, so short access-token TTL still applies as the primary control.

**Cost accepted (per the Q1 tradeoff):** correctness now rides on the per-call
membership/role gate rather than token-level org scoping — every camp-admin tool
MUST go through a shared `withOrgAccount(orgSlug)` guard (resolve account → resolve
profile in org → build ability), so the check can't be forgotten. This mirrors the
Slice-1 `withAccountWrite` shared-guard pattern.

**Q6 (tool surface) — Slice-2 build order (PLA-963 sub-issues):**
1. Foundation: `withOrgAccount` guard + `playaos_my_camps`.
2. Reads: `playaos_camp_members`, `playaos_camp_shifts` (CASL-gated, no mutations).
3. Writes: `playaos_approve_member` etc., each behind per-action confirmation.

## Considered and rejected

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
