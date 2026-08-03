# 068. Adopt MCP TypeScript SDK v2 (`@modelcontextprotocol/server`)

**Status:** Accepted

**Date:** 2026-08-03

**Amends:** [ADR-066](066-mcp-optional-sdk-peer-for-published-types.md) (the optional peer is now
`@modelcontextprotocol/server`, not `@modelcontextprotocol/sdk`)

## Context

Dependabot proposed bumping `mcp-handler` 1.1.0 → 2.1.0 (#1669). That is not a version bump:
mcp-handler 2.x swaps its peer from `@modelcontextprotocol/sdk` to `@modelcontextprotocol/server`
— a *different package*. CI failed with six `TS2345`s at `services/api/app/mcp/route.ts`, one per
`register*Tools(server)` call.

The v1 monolith `@modelcontextprotocol/sdk` was split upstream into `@modelcontextprotocol/core`,
`/client`, and `/server` (same repo, `modelcontextprotocol/typescript-sdk`). v2 is the stable
release line and implements the 2026-07-28 MCP spec; v1 is the previous era.

The failing PR could not be made green on its own, because the actual change spans the SDK
package swap, the published-peer contract from ADR-066, and one behavioural change in how the
verified token reaches a tool handler.

## Decision

### 1. Move `@playaos/mcp` and `services/api` to `@modelcontextprotocol/server` v2

The published optional peer (ADR-066 decision 3) becomes `@modelcontextprotocol/server: ^2.0.0`,
and `@modelcontextprotocol/sdk` is dropped from the manifest entirely rather than left alongside.
A consumer still on v1 gets a clean install failure instead of a `.d.ts` that resolves against
types which no longer exist. `packages/mcp/src/package-types-contract.test.ts` asserts both halves.

`@playaos/mcp` goes to **0.3.0** — the peer swap is breaking for external TypeScript consumers.

### 2. Tool registrations are unchanged; only the auth context moves

Worth recording because the CI error implied a far larger migration than the one performed.

All 27 `server.registerTool(name, { …, inputSchema: <raw zod shape> }, handler)` calls compile
**unmodified** against v2: the raw-`ZodRawShape` overload survives, marked `@deprecated`, and
auto-wraps with `z.object()`. The error's "missing properties `experimental`,
`handleAutomaticTaskPolling`, `resource`, `tool`, `prompt`" enumerated the *removed v1 shorthands*
(`.tool()` / `.resource()` / `.prompt()`), none of which this codebase used.

The one real change: the verified token moved from `extra.authInfo` to `ctx.http.authInfo`. v2
models it as part of the HTTP leg, which is correct — a stdio-served request carries no bearer
token. This codebase reads it in exactly one place, the `ToolExtra` interface in
`packages/mcp/src/tools/account-auth.ts`, so every `withAccount(extra, …)` call site is untouched.

Test harnesses typed that parameter `unknown`, so the fixtures went on constructing the v1 shape
and failed at runtime rather than at compile time. They are now typed `ToolExtra`, which is what
makes the next such move a build error instead of 17 red tests.

### 3. Keep `mcp-handler` rather than dropping it

v2 ships `createMcpHandler`, `requireBearerAuth`, `verifyBearerToken`,
`buildOAuthProtectedResourceMetadata` and `WebStandardStreamableHTTPServerTransport` natively, and
its handler is a web-standard `{ fetch, close, notify, bus }` that drops straight into a Next route
handler. mcp-handler is now close to a shim, and removing it is attractive.

We did not, because the two auth contracts differ in a way that would break the live connector:

- v2's `OAuthTokenVerifier.verifyAccessToken` **rejects any token whose `AuthInfo.expiresAt` is
  unset**. Neither path in `verifyMcpBearer` sets `expiresAt` — not the `pk_user_*` key, not the
  Supabase OAuth JWT. Switching to the native gate would 401 every caller.
- v2's verifier signals failure by throwing `OAuthError`; ours returns `undefined` to mean
  "anonymous, proceed" — which is what keeps the public read tools usable without an account.

Both are fixable, but they change the behaviour of a live OAuth Resource Server with a production
ChatGPT connector against it (ADR-055, ADR-058). That belongs in its own change with its own
end-to-end verification, not folded into a dependency migration.

## Alternatives considered

| Option | Rejected because |
| --- | --- |
| Merge Dependabot's #1669 as-is | Cannot go green: leaves the peer swap, imports, auth context, published contract and ADR undone |
| Pin `mcp-handler` at 1.x indefinitely | Its 1.1.0 peer pins `@modelcontextprotocol/sdk` at *exactly* `1.26.0`; already unsatisfied at `^1.30.0`. Freezes us on the pre-2026-07-28 era |
| Drop `mcp-handler`, use v2's native handler + `requireBearerAuth` | The `expiresAt` and throw-vs-undefined contract changes would break the live connector; deserves its own PR |
| Wrap raw shapes in `z.object()` while here | Unnecessary churn across 27 call sites; the overload still works and the change is independently reversible |

## Consequences

- `@playaos/mcp@0.3.0` requires `@modelcontextprotocol/server` ^2.0.0. External TypeScript
  consumers must update; the CLI (`npx playaos-mcp`) is unaffected, since tsup still inlines the
  SDK into the bundle.
- The hosted `/mcp` transport now negotiates the 2026-07-28 protocol. v2's `createMcpHandler`
  defaults to `legacy: 'stateless'`, so 2025-era clients continue to be served — **but no
  typecheck or unit test covers protocol negotiation against a real client.** The ChatGPT and
  Claude connectors must be exercised end-to-end against the preview deploy before merge.
- zod was already `^4.4.3` workspace-wide, satisfying v2's `>=4.2.0` floor. Had we still been on
  zod 3, this migration would have been blocked by runtime failures at `tools/list` rather than by
  type errors.
- `@modelcontextprotocol/core` arrives as a transitive dependency of `/server`.
