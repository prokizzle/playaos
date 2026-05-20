# 016 — `@playa-os/casl` workspace package extraction

**Status:** Accepted
**Date:** 2026-05-20
**Linear:** PLA-591 (Platform extraction Phase 1)

## Context

Root `src/lib/casl/` housed the CASL ability/preset/feature code. With `apps/platform/` becoming a real consumer (Phase 1 of the extraction; PLA-591), we need the same source available from two Next.js apps without duplication.

Three options:
1. **Copy** the files into `apps/platform/src/lib/casl/` — fast but introduces a divergence risk (preset definitions matter for org-creation correctness).
2. **Import** root `src/lib/casl/` from `apps/platform/` via a path-alias trick — couples the apps and breaks the deployable-isolation goal of the apps/* split.
3. **Extract** to a workspace package — one source of truth, both apps depend on it normally.

## Decision

Extract to `packages/casl/` (option 3). Package name `@playa-os/casl`, source-only export (no build step, mirrors `packages/shared` / `packages/auth` conventions). Depends on `@casl/ability` and `@playa-os/db` (for the `orgAbilities` table reference in `seedOrgAbilities`).

Root `src/lib/casl/*.ts` files become thin re-export shims (`export * from "@playa-os/casl"`) so existing portal callers (via `@/lib/casl/...`) continue to work without sweeping import rewrites in Phase 1. The shims are scheduled for deletion in the Phase 1 follow-up cleanup commit, after burn-in.

Also extracted in this PR (related but smaller):
- `packages/db/src/schemas/` — `insertOrgSchema`, `selectOrgSchema`, `insertProfileSchema`, `selectProfileSchema` via `drizzle-zod`. Root `src/lib/drizzle/schemas/*` shimmed identically.
- `ForbiddenError` added to `packages/auth/src/errors.ts` (was previously only in `src/lib/errors/errors.ts`). The new class extends `Error` directly rather than the root's `ActionError` base — call sites under `packages/casl/src/features.ts` use only `instanceof ForbiddenError` semantics, which both versions satisfy. If a future caller needs the `code`/`extra` properties on `ForbiddenError`, the broader `ActionError` hierarchy needs to migrate too — flagged for Phase 2 if it becomes a need.

## Consequences

**Positive:**
- `apps/platform/` and root `src/` (where the portal still lives) share the same preset/ability definitions. No divergence risk for org-creation feature toggles.
- Future `apps/portal/` extraction (Phase 2) gets the same import path for free.
- Package boundary documents the public CASL surface explicitly via `packages/casl/src/index.ts` — no more accidental coupling to internal helpers.

**Negative:**
- One more workspace package to maintain. Small offset by the source-only `main`/`types` pattern (no build step to keep in sync).
- The `ForbiddenError` divergence is real — root code that catches `ForbiddenError` and reads `.code` would silently see `undefined` if the throw originated from `@playa-os/casl/features.ts`. Mitigated by the fact that no current caller does this (verified via test suite passing after the swap), but worth knowing about during Phase 2 work that touches the error hierarchy.

**Migration path for portal extraction (Phase 2):**
When `apps/portal/` becomes a real deployable, its imports of `@/lib/casl/...` should be rewritten to `@playa-os/casl` directly (skipping the shim). The shim files in root `src/lib/casl/` can then be deleted entirely — they exist only because Phase 1 didn't want to churn portal code.
