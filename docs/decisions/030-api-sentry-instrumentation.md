# 030 — services/api Sentry instrumentation

**Status:** Accepted
**Date:** 2026-05-31
**PR:** #550

## Context

`services/api` had no error tracker after the 2026-05-31 outage recovery
(PRs #544–#548). `console.error` to Vercel runtime logs was the only
error signal — no aggregation, no grouping, no alerting, no symbolication.
The portal and platform Next.js apps already use `@sentry/nextjs`; the api
service needed an equivalent.

## Decision

Add `@sentry/node` as a top-level dependency of `services/api` and
initialize it from `lib/sentry.ts`. Wire two entry points:

- **`src/handler-entry.ts` (Vercel handler source)** — `import "./lib/sentry.js"`
  at the top so Sentry initializes on function cold start. tsup bundles
  this entry into `api/[[...route]].js` (see `services/api/tsup.config.ts`),
  which is what Vercel actually deploys.
- **`src/server.ts` (Railway/Docker long-running entry)** — same import,
  plus `await flushSentry(2000)` before `process.exit` in the shutdown
  handler so SIGTERM doesn't drop in-flight events.

`captureException(err, extra)` is the only place that forwards errors to
Sentry; the global Hono `errorHandler` calls it for unknown (non-ApiError)
errors. Expected 4xx errors are NOT captured — they'd drown out real
failures.

## Bundling strategy

Marked `@sentry/node` as `external` in `services/api/tsup.config.ts`.
`@sentry/node` ships native instrumentation hooks; inlining it via tsup
would either fail at build (some modules use dynamic require) or ship a
broken bundle. Letting Vercel install `@sentry/node` via npm gives the
runtime access to the full package tree on the function's
`node_modules/`.

This is the **only** workspace dep that stays external in the api bundle.
All `@playa-os/*` workspace deps continue to be inlined via
`noExternal: [/^@playa-os\//]` so the per-`.ts` Vercel auto-compile
problem from PR #548 stays fixed.

## Sampling + tagging

- `tracesSampleRate: 0.1` — 10% trace sampling. We're not yet using
  performance traces; raise if/when we start.
- `release` falls back across `VERCEL_GIT_COMMIT_SHA`,
  `RAILWAY_GIT_COMMIT_SHA`, `GIT_COMMIT_SHA`, `APP_VERSION` so Sentry
  events are pinned to a commit on every deploy target.
- `environment` falls back from `VERCEL_ENV` to `NODE_ENV` for the same
  cross-target reason. Without this fallback every Railway error was
  tagged `environment: "development"`.

## Alternatives considered

- **Datadog** — heavier and licensed; we already have a Sentry org for
  the Next.js apps.
- **OpenTelemetry only** — single-service today; OTel adds operational
  surface (collector, backend) without near-term payoff. Reconsider when
  api → other-service chains exist.
- **No tracker, structured logs only** — partial: log aggregation answers
  "how many errors per hour" but not "what's the new error class on this
  deploy" or "which org is hitting it." Sentry's grouping + release
  tagging is the value add.

## Follow-ups

- Persist per-API-key usage to a DB table (PR #550 uses structured logs
  only).
- Wire Drizzle's `logger` option for true per-query slow-log (touches
  `packages/db`, deferred).
- PII redaction on query params in logged paths (need PII inventory).
