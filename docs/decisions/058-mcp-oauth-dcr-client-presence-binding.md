# 058. MCP OAuth — enable DCR + client-presence binding (amends ADR-055)

**Status:** Accepted

**Date:** 2026-07-26

## Context

[ADR-055](055-mcp-oauth-resource-server.md) shipped `/mcp` as an OAuth Resource Server for the gift-layer personal account, with two hard requirements that turned out to be mutually exclusive **in practice** once we tried a real hosted connector:

- **Gate 1b — DCR disabled.** Dynamic Client Registration (`allow_dynamic_registration`) was turned off, and `/mcp` bound to a single pre-provisioned `mcp_personal` client (blocker #3/#4).
- **Reality — hosted MCP connectors require DCR.** ChatGPT's remote-MCP connector obtains its `client_id` *only* via DCR; it exposes no manual client-id field (unlike GPT Actions). With DCR off, ChatGPT sends a non-UUID placeholder to `/oauth/authorize` and Supabase returns `400 invalid client_id format` (confirmed in the auth logs, 2026-07-26).

The two can't be reconciled by binding on a different claim: Supabase's Authorization Server advertises **no resource-indicator / `resource` parameter support** (`resource_parameter_supported` absent from `/.well-known/oauth-authorization-server`), so the only per-token discriminator is `client_id`. A fixed `client_id` binding is therefore incompatible with DCR's dynamic client ids.

## Decision

Amend ADR-055 for Slice 1:

1. **Enable DCR** (`allow_dynamic_registration = true`) on the shared Supabase AS so hosted connectors can register.
2. **Loosen `/mcp` token binding from fixed-client to client-presence.** `verifyMcpBearer` now accepts any verified Supabase OAuth JWT that **carries a non-empty `client_id`** (minted through the authorize flow for *some* registered client) and a `sub`. A bare Supabase **session** token (login cookie, `aud=authenticated`, no `client_id`) is still **rejected** — that keeps the confused-deputy / passthrough hole closed for portal/platform session cookies. Every action is scoped to the token's own `sub`.

The pre-provisioned `mcp_personal` client and the `MCP_PERSONAL_CLIENT_ID` env var are no longer part of the binding and are retired (the `mcp_personal` schema kind stays — it's still the right shape for an org-less client, and Option A's DB invariant is harmless).

## Considered and rejected

- **Keep DCR off; tell users to use a manual-client_id client** (Claude Desktop config, VS Code, MCP CLI with the pre-provisioned client). Rejected as the default: it excludes ChatGPT, the primary target. These clients still work — client-presence binding accepts them too.
- **Bind by `aud`/resource** (ADR-055 blocker #3 option b). Rejected: Supabase's AS doesn't support resource indicators, so there's no resource-scoped `aud` to verify.
- **Maintain a `client_id` allowlist.** Rejected for the ChatGPT case: DCR mints a fresh `client_id` per registration, so an allowlist is brittle and would need constant updates.

## Consequences

- **+** ChatGPT (and any DCR-based connector) can authenticate to `/mcp`; the gift-layer account is reachable from hosted agents.
- **+** Session tokens are still rejected — the specific passthrough hole ADR-055 blocker #3 worried about (portal/platform login cookies replayed at `/mcp`) stays closed.
- **+** Actions are `sub`-scoped; a token only ever touches its own gift-layer data (public marketplace posts, the caller's own packing list) — low severity, which bounds the blast radius.
- **−** **DCR widens the shared-AS attack surface (the ADR-055 gate-1b risk, now accepted).** Anyone can register a client with arbitrary redirect URIs on the same Supabase project that also issues portal/platform/api tokens. `/mcp` itself is bounded (session-reject + `sub`-scope + gift-layer), but portal/platform do **not** audience-bind, so a rogue DCR client remains a phishing vector for *those* surfaces. This is a project-wide OAuth posture change, not just an `/mcp` change.
- **−** Any authenticated Supabase user can now use `/mcp` as their own gift-layer account via any OAuth client — intended, but worth stating: `/mcp` is no longer restricted to a single blessed connector.
- **−** Revocation gap unchanged from ADR-055 (stateless JWT; short TTL is the only mitigation).

## Follow-ups (hardening — tracked separately)

- ~~Audience-bind portal/platform token acceptance (so a rogue DCR client's token can't act there)~~ — **done (PLA-964).** Every Supabase-token path already required org claims (rejecting org-less DCR/`mcp_personal` tokens) except `requirePortalAuth`'s Bearer branch, which took the org from the host and accepted any token by `sub`; it now rejects an OAuth-*client* token (carries `client_id`) whose org claims don't match the host org. Platform uses cookie-session `getUser()` (no Bearer path). A dedicated Supabase project / AS for MCP remains an option if broader isolation is wanted.
- Re-pin `/mcp` to a client allowlist if Supabase later supports DCR-with-redirect-URI-allowlist or resource indicators.

## Cross-references

ADR-055 (Slice 1 resource server — amended here), ADR-019 (OAuth client provisioning), ADR-020 (access-token hook), ADR-013 (RLS). Supersedes ADR-055 gate 1b (DCR-off) and its fixed-client audience binding (blocker #3/#4 resolution) for Slice 1.
