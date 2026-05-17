# ADR-015: Consume `@playaos/auth-ui` from the root workspace (transpilePackages)

**Status**: Accepted  
**Date**: 2026-05-17  
**Linear**: PLA-571  
**Related**: ADR-005 (three-tier kit), ADR-014 (auth app IdP extraction)

## Context

The standalone `apps/auth` Next deploy (`auth.playaos.app`) ships camp-branded and neutral login/sign-up UX. Clerk flows (`useSignIn`, `useSignUp`, SSO callback wiring) matched the portal implementation closely enough that duplicating JSX in auth-only would regress parity with `@playaos/auth-ui`'s shared `LoginCard`.

Root `next.config.mjs` already transpiled `@playaos/ui*` and `@playaos/sdk` for portal RSC/App Router bundles. Omitting `@playaos/auth-ui` would either break imports or compile with stale/non-transpiled source.

## Decision

Add `@playaos/auth-ui` to workspace dependencies and list it alongside the other PlayaOS-branded kit packages under `nextConfig.transpilePackages` so the auth Next app consumes the shared package consistently with `@playaos/ui-kit`.

Alternatives rejected: copying `LoginCard` into `apps/auth` (maintains drift and doubles Clerk edge-case fixes); depending on `@playaos/auth-ui/dist` artifacts only without transpile (breaks workspace `pnpm` symlink + React Compiler assumptions in dev).

## Consequences

- Auth app UI changes flow through `@playaos/auth-ui`; ship kit changes plus auth integration in one PR when behavior must move in lock-step.
- `pnpm install` pulls the workspace package; Turbopack/CI must keep `transpilePackages` in sync if new shared auth UI packages are introduced.
