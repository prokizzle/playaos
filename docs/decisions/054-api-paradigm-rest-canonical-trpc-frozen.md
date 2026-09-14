# 54. API paradigm: REST v1 is canonical, tRPC is frozen

**Date:** 2026-07-23 (amended 2026-07-31 — tRPC fully removed, PLA-1004/1005)

## Status

Accepted

## Context

`services/api` runs three parallel routing surfaces (PLA-928):

1. **tRPC** — `services/api/src/trpc/routers/*` (~21 routers), Supabase-JWT auth, mounted at `/trpc/*`.
2. **REST v1** — `services/api/src/routes/v1/*`, `pk_live_*` API-key auth, the published
   `@playaos/api-client` SDK (npm, OpenAPI/Swagger at `/docs`), `https://api.playaos.app/api/v1`.
3. **Embed** — `services/api/src/routes/embed/*`, cross-origin iframe widgets, camp-key auth +
   per-key CORS (ADR-052), `https://api.playaos.app/api/embed/v1`.

Each surface duplicated the same cross-cutting concerns (auth, validation, error mapping), and it was
undocumented which surface a new feature belongs to. A layer-by-layer investigation (PLA-928)
established:

- **The two REST surfaces cannot be removed.** `/api/v1` is a published external contract
  (`@playaos/api-client` v0.11.0, `pk_live_*`, OpenAPI, non-TS clients, `packages/sdk` SSE). Embed
  serves cross-origin iframes on third-party origins — impossible over tRPC (CORS + camp-key auth).
- **tRPC has no production clients.** `apps/portal/src/lib/api.ts` and `apps/platform/src/lib/api.ts`
  both `createClient(...)` from `@playaos/api-client` (REST HTTP) — there is no `@trpc/client`,
  `@trpc/react`, or `httpBatchLink` usage anywhere. First-party ↔ API is **cross-origin**
  (`{slug}.playaos.app` → `api.playaos.app`), behind the same `pk_live_*` key auth as external
  callers — not tRPC's same-origin, per-user-JWT sweet spot.
- **tRPC holds no unique logic.** Its routers delegate to `@playa-os/portal-data` — the same domain
  layer `/api/v1` calls. It is a thin adapter, not the source of truth.
- **The project already treats orphan tRPC routers as dead weight.** The `dues` (PLA-683) and
  `scholarships` (PLA-937) tRPC routers were deleted as "divergent re-implementations with no
  consumers anywhere in the repo" (see `services/api/src/trpc/router.ts`).

The 2026-04-22 developer-platform spec intended "tRPC as internal implementation, REST as the public
surface (REST wraps tRPC)". That never materialized: REST became a **parallel** implementation over
`portal-data` and tRPC an orphan wrapped by nothing.

Making tRPC the canonical first-party surface would add a *second* first-party client path alongside
the REST SDK — which can never be removed because external non-TS clients require it — for zero user
benefit and real migration churn. That is the opposite of consolidation.

## Decision

**REST `/api/v1`, consumed through `@playaos/api-client`, is the single canonical API paradigm for
both first-party (portal, platform) and external consumers. The embed surface (`/api/embed/v1`)
remains, and only, for cross-origin iframe widgets. tRPC is frozen — and as of PLA-1004/1005,
fully removed from `services/api`.**

1. **New work goes to `/api/v1`.** Add first-party and external endpoints there (or to `/api/embed/v1`
   when the caller is a cross-origin iframe). Do **not** reintroduce a tRPC tree or `/trpc` mount
   (`services/api/src/__tests__/no-trpc.test.ts`).
2. **tRPC was deprecated, then deleted.** PLA-1004 removed all domain routers after proving zero
   in-repo clients; PLA-1005 removed the empty `/trpc` mount and `@trpc/server` / `@hono/trpc-server`
   dependencies.
3. **Domain logic stays in `@playa-os/portal-data`.** REST and embed are thin adapters over it;
   portal Server Actions should call `portal-data` rather than re-embedding org-scoped Drizzle
   (PLA-903 / PLA-1003).

## Consequences

- One documented, versioned, dogfooded client contract (`@playaos/api-client` + OpenAPI) for every
  audience; the "which surface?" question for new work has a single answer.
- No investment in a tRPC client migration that would have produced a second first-party path and
  strictly more surface to maintain.
- First-party keeps its end-to-end types from the OpenAPI-derived SDK types rather than tRPC
  inference — an acceptable trade, since the SDK is already the shipped external contract.
- Guardrails: `services/api/src/__tests__/no-trpc.test.ts` fails if `src/trpc/`, `/trpc`, or tRPC
  package deps reappear.
- If a future first-party-only, same-origin, high-frequency surface ever emerges where tRPC's
  batching/inference genuinely win, this decision can be revisited with a superseding ADR — but not
  on the current cross-origin, external-SDK-anchored topology.

## Related

- [ADR-089: Scheduled jobs that need Node run on services/api, invoked by pg_cron](089-node-scheduled-jobs-invoked-by-pg-cron.md) — machine-only `/api/internal/*` routes, never a product surface
