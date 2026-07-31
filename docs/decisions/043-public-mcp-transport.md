# 043. Public MCP transport & anonymous auth posture

**Status:** Accepted

**Date:** 2026-06-27

> **Auth posture superseded by [ADR-062](062-account-required-public-mcp.md).**
> The transport and route decisions remain current, but `/mcp` now requires a
> free PlayaOS account instead of allowing anonymous access.

## Context

The gift layer (PLA-848 / M2) exposes public PlayaOS data (Burning Man events + art, the canonical packing list, the public camp directory) to MCP-native clients (ChatGPT Apps SDK, Claude connectors). The data and tools already exist:

- `@playaos/mcp` `registerPublicTools(server)` registers the anonymous tools, isolated behind `createServer({ publicOnly: true })` so the per-org private tools are never reachable in public mode.
- The same data backs the `/api/public/*` REST surface.

What remained was **hosting the public MCP server over HTTP**. The MCP SDK (`@modelcontextprotocol/sdk`) ships `StreamableHTTPServerTransport`, but it is written against Node's `http` `req`/`res`. `services/api` is a Next.js App Router app on Vercel whose handlers speak Web `Request`/`Response` (via `hono/vercel`), so wiring the transport directly would require a hand-written Web↔Node bridge plus session management.

## Decision

1. **Host via `mcp-handler`** (Vercel's adapter, `^1.1.0`) rather than wiring `StreamableHTTPServerTransport` by hand. `createMcpHandler(init)` returns a Web-standard `(Request) => Response` handler that owns the Streamable-HTTP transport, so we export it as the route's `GET`/`POST`. This is the pattern in Vercel's `chatgpt-apps-sdk-nextjs-starter` template.

2. **Dedicated Next route, not the Hono catch-all.** The server lives at `services/api/app/mcp/route.ts` (served at `/mcp`). A specific App Router route takes precedence over the optional catch-all `app/[[...route]]/route.ts`, so all other paths still flow to Hono. The MCP route therefore does **not** inherit Hono's middleware (request-id, logging, CORS, `publicRateLimit`).

3. **Stateless + anonymous.** No session store, no API key — anonymity is the gift. Only `registerPublicTools` is registered (public data only). `@playaos/mcp` is added to `transpilePackages` so Next compiles its source directly.

4. **Own IP rate limit.** Because the route bypasses Hono, `checkMcpRateLimit(req)` (`src/lib/mcp-rate-limit.ts`) stands in for `publicRateLimit()` — the same in-memory, per-instance fixed-window posture (60 req / 60 s, `X-RateLimit-*` + `Retry-After`).

## Consequences

- **+** ~15 lines of hosting code; no bespoke transport/bridge to maintain. Matches the official Vercel/ChatGPT pattern, easing the M3 ChatGPT-app (widgets) work.
- **+** Hard isolation from authed data (public server mode + separate route).
- **−** New runtime deps in `services/api`: `mcp-handler`, `@playaos/mcp`, `@modelcontextprotocol/sdk`. `mcp-handler`'s peer pins `@modelcontextprotocol/sdk@1.26.0` while we run `^1.29.0` — a peer-range warning only; the registerTool API is stable across 1.26–1.29.
- **−** Rate limit + any future session state are per-instance (Fluid Compute), not distributed — a pragmatic abuse guard, not a quota. Revisit with Redis (`mcp-handler` supports `redisUrl`) if abuse warrants.
- **−** No CORS on the route yet; MCP clients that call from a browser context may need it added. Server-to-server clients (ChatGPT/Claude proxies) don't.
- The design doc's `/api/mcp` path is realized as `/mcp` (cleaner, avoids `mcp-handler` basePath config; `/api/*` is Hono's namespace).
