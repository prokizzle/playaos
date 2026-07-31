# 062. Require a free account for the hosted MCP app

**Status:** Accepted

**Date:** 2026-07-30

## Context

[ADR-043](043-public-mcp-transport.md) established `/mcp` as an anonymous
gift-layer transport. [ADR-055](055-mcp-oauth-resource-server.md) later added
optional OAuth for personal tools while preserving anonymous public reads.

That mixed posture prevents clients from reliably initiating account linking:
an unauthenticated `initialize` succeeds, so clients such as MCP Inspector see
no OAuth challenge, and account-only tool errors occur after the connection is
already established. PlayaOS now wants every MCP user to have a free account,
while the underlying public REST data remains publicly accessible.

## Decision

1. The existing hosted endpoint, `https://api.playaos.app/mcp`, requires a
   verified bearer on every `GET` and `POST`. Accepted credentials remain a
   Supabase OAuth access token carrying `client_id` and `sub`, or a personal
   `pk_user_*` key.
2. An unauthenticated request returns `401 Unauthorized` with
   `WWW-Authenticate` pointing to
   `/.well-known/oauth-protected-resource/mcp`. This makes OAuth discovery part
   of connection setup rather than a later tool-level failure.
3. Every hosted tool advertises an OAuth security scheme through tool `_meta`.
   The advertised scopes are the OIDC scopes Supabase can actually issue:
   `openid profile email`. The resource server continues mapping a verified
   personal token to its internal `public:write` capability.
4. `/mcp` handles browser preflight and emits bearer-safe CORS headers on normal,
   challenged, and rate-limited responses.
5. There is no parallel anonymous MCP endpoint. The public REST API remains the
   unauthenticated distribution surface for public gift-layer data.

## Consequences

- **+** ChatGPT and other OAuth-capable hosts receive an auth challenge before
  scanning or calling tools, so every MCP user signs in or creates a free
  PlayaOS account.
- **+** OAuth metadata no longer asks Supabase for the unsupported custom
  `public:write` scope.
- **+** MCP Inspector and browser-originated clients can complete preflight.
- **−** Existing anonymous MCP clients must reconnect with OAuth or a personal
  key.
- **−** Deep Research use through this MCP now requires account linking, even
  though the records it searches are public.

## Cross-references

ADR-043 (public MCP transport), ADR-055 (OAuth resource server), ADR-058 (DCR
and client-presence binding).
