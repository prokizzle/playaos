# Camp site template — agent guide

A reference camp website (ADR-120, ADR-139). It is a **camp consumer app**: its `package.json`
marker `playaos.campConsumer` (`site-template`, `web`) registers it with CI selection, local verify
and the boundary tests (`scripts/ci/camp-apps.mjs`).

## Rules

- Import only published `@playaos/*` packages. Never `@playa-os/*`, the database, `portal-data` or a
  relative path into `packages/` or `services/`. `scripts/ci/camp-boundaries.test.mjs` enforces this.
- No real camp names, domains, photos or member data. Use "Example Camp".
- The org API key is read only in `lib/playaos.ts` (`server-only`). Nothing browser-side gets it.
- Read configuration per request through `lib/config.ts`. Never at module load: the build has no env.
- Keep "unconfigured", "unavailable" and "empty" distinct (`lib/loaded.ts`).
- Scope member reads by event (`eventId`). Do not derive a scope from the current date or a year.
- Identity comes from the API (`members.get("me")`), never from decoding the access token.

## Commands (from the repo root)

```bash
pnpm --filter @playa-os/camp-site-template lint
pnpm --filter @playa-os/camp-site-template typecheck
pnpm --filter @playa-os/camp-site-template test
pnpm --filter @playa-os/camp-site-template build
```

Root Vitest and Biome exclude this directory; it has its own `vitest.config.mts` and `biome.json`.
There is no Vercel project for it: CI builds it, nobody deploys it.
