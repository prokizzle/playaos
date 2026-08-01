# 066. Optional peerDependency for @playaos/mcp published types

**Status:** Accepted

**Date:** 2026-08-01

## Context

`@playaos/mcp` advertised `types` / `exports["."].types` as `./src/index.ts`, but `files`
only ships `dist/` — so the published npm tarball claimed types that were not present
(PLA-985). Emitting `dist/index.d.ts` is necessary but not sufficient: the declaration
file imports `@modelcontextprotocol/sdk/server/mcp.js`, which was only a `devDependency`.

The runtime bundle already inlines the SDK (`tsup` `noExternal`), so CLI/`npx` users do
not need it at runtime. Library TypeScript consumers who import `createServer` do need
the SDK types to resolve the `.d.ts`.

## Decision

1. Emit declarations for the **library** (`index`) entry only — not the `cli` entry
   (dual-entry dts hits TS6307; see comments in `packages/mcp/tsup.config.ts`).
2. Point `types` / `exports.types` at `./dist/index.d.ts`.
3. Declare `@modelcontextprotocol/sdk` as an **optional** `peerDependency` (kept in
   `devDependencies` for the workspace build).

## Alternatives considered

| Option | Rejected because |
| --- | --- |
| Promote SDK to `dependencies` | Redundant install for every CLI user; runtime already bundles it |
| Drop `types` via `publishConfig` | Honest but abandons library consumers; package already exports a typed API |

## Consequences

- Clean `npm pack` installs include `.d.ts` files.
- External TS consumers who want types install `@modelcontextprotocol/sdk` themselves
  (or already have it). CLI-only installs stay lean.
- Workspace consumers typecheck against `dist/index.d.ts` after `pnpm --filter @playaos/mcp build`.
