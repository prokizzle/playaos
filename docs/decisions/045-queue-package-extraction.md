# 045 — Extract `@playa-os/queue` from `@playa-os/portal-infra`

- **Status:** Accepted
- **Date:** 2026-06-27
- **Context:** PLA-848 (Public Gift Layer), M4 marketplace

## Context

The pgmq producer (`enqueue`), queue config (`isQueueEnabled`, `QUEUE_CONFIG`), and
payload types (`EmailQueuePayload`, etc.) lived in `@playa-os/portal-infra/queue/*`.
That package is portal-scoped, but the queue infra is platform-level: the org-less
public/gift-layer API (`services/api`) now needs to enqueue email jobs (marketplace
reply notifications) for the SES worker to send, and it has no business depending on
a *portal* package to do so.

## Decision

Extract the queue into a dedicated **`@playa-os/queue`** workspace package.

- **Source-only package** (exports map to `src/*.ts`), mirroring `@playa-os/portal-infra`,
  so consumers transpile it — added to `transpilePackages` in the apps that use it
  (`apps/portal`, root `src`; `services/api` will add it when the reply slice lands).
- **`producer.ts` is self-contained**: it creates its own service-role Supabase client
  (`createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })`)
  instead of importing `createServerSupabaseClient` from portal-infra. This avoids a
  circular dependency (`queue → portal-infra → …`) and makes the package usable from
  the portal, the public API, and workers alike. **Behavior-preserving**:
  `createServerSupabaseClient` was already aliased to the service-role client, so the
  Postgres role `pgmq_send` runs as is unchanged.
- All 9 importers (`packages/portal-data/*`, `apps/portal/*`, `src/lib/analytics/server.ts`)
  now import from `@playa-os/queue`; the `./queue` / `./queue/*` exports were removed
  from `@playa-os/portal-infra`.

## Consequences

- Queue infra is reusable by any package/service without a portal dependency.
- One more workspace package + `transpilePackages` entry per consuming Next app.
- No runtime behavior change: same pgmq RPC, same service-role client, same payloads.
- Edge Function `supabase/functions/process-queue/*` still duplicates `QUEUE_CONFIG`
  values (it cannot import from `src/`); the note to keep them in sync moved with `config.ts`.
