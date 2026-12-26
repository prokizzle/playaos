# Camp mobile template — agent guide

A reference camp mobile app (Expo Router, ADR-120, ADR-139). It is a **camp consumer app**: its
`package.json` marker `playaos.campConsumer` (`mobile-template`, `native`) registers it with CI
selection, local verify and the boundary tests (`scripts/ci/camp-apps.mjs`).

## Rules

- Never import `@playa-os/*`, the database, `portal-data` or a relative path into `packages/` or
  `services/`. `scripts/ci/camp-boundaries.test.mjs` enforces this.
- No real camp names, domains, photos or member data. Use "Example Camp".
- No secret in the bundle: no org API key, client secret or session secret. Camp data comes from a
  camp-site-template deployment (`/api/app/v1`), authenticated with the member's own token.
  `lib/no-secrets.test.ts` enforces this.
- Read `EXPO_PUBLIC_*` only in `lib/env.ts`, spelled out in full, and validate it in `lib/config.ts`.
- Keep native modules out of the logic: `lib/auth.ts`, `lib/api.ts`, `lib/pkce.ts` and
  `lib/token-store.ts` take their dependencies as arguments; `lib/native.ts` wires the real ones.
- Keep "unconfigured", "unavailable" and "empty" distinct (`ApiResult` in `lib/api.ts`).
- Scope member reads by event (`eventId`). Do not derive a scope from the current date or a year.
- When another native camp app shares the workspace, keep the Expo SDK sets equal so the workspace
  resolves one React Native.

## Commands (from the repo root)

```bash
pnpm --filter @playa-os/camp-mobile-template lint
pnpm --filter @playa-os/camp-mobile-template typecheck
pnpm --filter @playa-os/camp-mobile-template test
pnpm --filter @playa-os/camp-mobile-template check:expo
pnpm --filter @playa-os/camp-mobile-template build
```

Root Vitest and Biome exclude this directory; it has its own `vitest.config.ts` and `biome.json`.
There is no EAS project or release workflow for it: CI checks and exports it, nobody ships it.
