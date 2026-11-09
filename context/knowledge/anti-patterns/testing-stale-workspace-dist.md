# Anti-pattern: Testing a workspace package's stale `dist`

## Problem

Most `packages/*` declare `exports` as `{ types: "./src/…", default: "./dist/…" }`. Typecheck reads `src`, but Node and Vitest take `default`, so a test imports whatever was last built. In a rebased worktree, `packages/db/dist` still held the pre-#2337 bike code. The portal-data RLS suite then reported a 40P01 bike deadlock on a healthy main (playa-0i3qp.11.51). The same gap can just as easily pass a broken change.

The root `vitest.config.ts` already routed workspace imports to source (PLA-1047). `scripts/test-rls.sh` runs suites through `pnpm --filter <pkg> exec vitest`, though, and that loads the package's own config, which had no such routing.

## Use instead

Every vitest config that runs workspace code uses `resolveWorkspaceSrc(repoRoot)` from `vitest/resolve-workspace-src.ts`. The plugin maps each package's `exports` to its `src` file, so no build step is needed and no `dist` is ever tested.

- `src/__tests__/rls-suites-resolve-src.test.ts` fails when a config that `test-rls.sh` runs lacks the plugin.
- `workspace-src-resolution.test.ts` in each such package proves at runtime that `@playa-os/db/schema` and `@playa-os/shared` are the source modules.

Do not fix this by rebuilding before tests. A rebuild only covers runs that go through the script, it costs every run, and it leaves a second resolution path that differs from CI's.

## Related

- [Lock order](../patterns/event-row-lock-order.md): the false deadlock that exposed this.
- [Stale source checkout](./stale-source-checkout-import.md)

## Status

- **Created**: 2026-11-09
- **Status**: Active
- The remaining package configs (not on the RLS path) are playa-0i3qp.11.52.
