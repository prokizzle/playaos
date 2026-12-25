# ADR-137: Replace next-axiom with the @axiomhq/nextjs SDK

**Status**: Accepted
**Date**: 2026-12-25

## Context

The root marketing site, `@playa-os/portal-infra` and `apps/wafflecamp` used `next-axiom` 1.10.0, its
last release. The project now states "next-axiom is deprecated, use the new @axiomhq/nextjs sdk
instead", and gets bug fixes only.

How it was wired:

- `withAxiom(nextConfig)` in the root and wafflecamp `next.config.mjs` added the `/_axiom` log proxy.
- `<AxiomWebVitals />` sat in the root `(app)` layout.
- The shared `logError` / `logWarning` / `logInfo` / `logDebug` in
  `packages/portal-infra/src/errors/logger.ts` called next-axiom's `log` singleton. Nothing flushed it.
- `apps/portal` and `apps/platform`, the apps most of that logger runs in, never had `withAxiom`.
  `services/api`, `apps/auth` and `apps/brc-pickleball-club` log to stdout only.

The shared logger is imported by about 130 client components as well as by server code, so whatever
replaces `log` has to load in a browser bundle.

## Decision

1. **Use `@axiomhq/logging` + `@axiomhq/js` + `@axiomhq/nextjs` + `@axiomhq/react` 0.4.1.**
   `@axiomhq/js` is pinned to `^1.8.0`, because `@axiomhq/logging@0.4.1` peers on `@axiomhq/js@^1`.
   `next-axiom` is removed from every `package.json`.
2. **One isomorphic logger in `@playa-os/portal-infra/axiom/logger`.** It imports only browser-safe
   entry points. The `@axiomhq/nextjs` server entry builds an `AsyncLocalStorage` at module load and
   would crash a client bundle, so only `@axiomhq/nextjs/client` (its formatters) is used.
   - On the server, with `AXIOM_TOKEN` and `AXIOM_DATASET` set, events go to Axiom through
     `AxiomJSTransport` + `AxiomWithoutBatching`.
   - In the browser, with `NEXT_PUBLIC_AXIOM_ENABLED=true`, events go through `ProxyTransport` to
     the app's `POST /api/axiom`.
   - Otherwise a no-op transport is used. No Axiom client is built, nothing is sent, printed or
     thrown. This covers local dev, tests and previews without the env.
3. **The token is server-only.** It is `AXIOM_TOKEN`, never `NEXT_PUBLIC_AXIOM_TOKEN`, even though
   Axiom's docs use the public name. Browser logs reach Axiom only through the proxy route.
4. **Logging never blocks or fails a request.** `emitAxiomLog` catches every error. Fields are
   redacted first, which also breaks circular references; the SDK's `JSON.stringify` would throw on
   them. On the server, flushing is handed to the request-scoped `waitUntil` and is not awaited. The
   logger looks it up on `Symbol.for("@vercel/request-context")` (the Vercel runtime; exactly what
   `@vercel/functions`' `waitUntil` reads), then on `Symbol.for("@next/request-context")` (Next itself,
   for `next start`). `@vercel/functions` is not imported: its root entry also loads its cache and
   database helpers, and this module ships in client bundles. `next/server`'s `after()` is not used
   either: it throws outside a request scope. With neither context the flush still runs unawaited,
   which is safe on a long-lived server and best effort elsewhere. Unit tests cover both lookups.
5. **Secrets are redacted, in messages and fields.** A key is masked when its last word is `token`
   (`accessToken`, `refresh_token`; not `tokenExpiresAt` or `hasToken`), when it is exactly `code`, or
   when any word is secret, password, authorization, cookie, credential, jwt, session, signature or
   otp (`otpCode`), or it is an api / private / secret key. Bearer tokens, JWTs (`eyJ…`) and Axiom
   tokens (`xaat-…`) are masked anywhere inside a string, messages included. Email addresses are not
   masked: several messages carry one on purpose (for example the wafflecamp token-expiry cron), as
   they did under next-axiom.
6. **Custom `onRequestError` and proxy route, not the SDK's.**
   - `createOnRequestError` attaches the whole request, headers included, which would ship session
     cookies. Ours logs the method, the path without its query string (OAuth codes live there) and
     Next's route context.
   - `createProxyRouteHandler` reads an unbounded body and forwards anything. Ours rate-limits each
     client IP to 120 batches a minute (per instance; 429 with `Retry-After`, which `ProxyTransport`
     honours), stops reading the body past 64 KiB even without a `content-length` header, accepts
     only an array of objects (at most 100), keeps only the keys the SDKs send (`_time`, `level`,
     `message`, `fields`, `@app`, `webVital`, `path`) with a valid level, redacts, and stamps
     `source` (`web-vital` for web vitals, else `browser-log`).
7. **Per-app wiring.**
   - Root: `<AxiomWebVitals />` from portal-infra replaces next-axiom's component; adds
     `/api/axiom`; `withAxiom` is removed from `next.config.mjs`.
   - Portal: `onRequestError` calls Axiom, then Sentry, both after the existing E975 filter. Adds
     `/api/axiom`, public in the middleware.
   - Platform: a new `src/instrumentation.ts` exports the Axiom `onRequestError`; adds `/api/axiom`,
     public in the middleware. Sentry setup is unchanged.
   - Wafflecamp: keeps a local copy in `src/lib/axiom/`, because camp sites must not import internal
     `@playa-os/*` packages. `/api/axiom` replaces `/_axiom` in its public-route list, and
     `onRequestError` calls Axiom, then Sentry.
   - `/api/axiom` is public in every app. A signed-out page can still log, a log batch never runs the
     Supabase session and org lookup, and the handler does its own validation and rate limiting.
8. **Both loggers (portal-infra and the wafflecamp copy) always write `console.error` in
   `logError`,** so `vercel logs` and any drain keep every error line. Without Axiom, `logWarning`,
   `logInfo` and `logDebug` print to the console instead, as next-axiom did. Local dev
   (`NODE_ENV=development`) prints every level, debug included. Elsewhere lines below the configured
   level are dropped, and tests stay quiet.
9. **Default level is `info`, not next-axiom's `debug`.** Debug lines (the wafflecamp middleware's
   `logDebug` calls, for example) no longer reach Axiom unless `NEXT_PUBLIC_AXIOM_LOG_LEVEL=debug` is
   set. They still print in local dev.
10. **Server events carry the deployment.** A formatter adds `vercel: { environment, region,
    deploymentId }` from `VERCEL_ENV`, `VERCEL_REGION` and `VERCEL_DEPLOYMENT_ID`, standing in for the
    `@axiomhq/nextjs` server-entry formatter that cannot be loaded here.
11. **No change to `services/api`, `apps/auth` or `apps/brc-pickleball-club`.** `services/api` already
   writes one JSON object per line to stdout. Sending those lines through the SDK as well would
   ingest each one twice wherever a Vercel log drain exists, and would put a network call on the
   request path. Auth keeps its no-PII stance. Middleware request logging is also skipped, because a
   drain already captures HTTP logs.

## Consequences

- Server logs from the shared logger now reach Axiom from portal and platform, which they never did
  before, once `AXIOM_TOKEN` and `AXIOM_DATASET` are set on those Vercel projects. Until then every
  app behaves as before, minus Axiom.
- **Double ingestion — decide before setting `AXIOM_TOKEN`.** Where a Vercel→Axiom log drain exists,
  every `logError` line arrives twice: once from stdout through the drain, once from the SDK. The SDK
  copy has `source: "server-log"` and an `@app.next-axiom-version` field, so dashboards can tell them
  apart, but cost and error counts double. Whether a drain is installed could not be checked when
  this was written. Per project, either leave `AXIOM_TOKEN` unset where the drain is kept (server
  logs then come only from the drain, and the browser proxy stays off too), or remove the drain.
- `POST /api/axiom` is public in every app. Anyone can post into the dataset, bounded by the per-IP
  rate limit, 100 events and 64 KiB per batch. The limit is per serverless instance, so the global
  ceiling grows with instance count.
- The wafflecamp copy has to be kept in step with portal-infra by hand.
- Removing `@axiomhq/*` later means changing `packages/portal-infra/src/axiom/` and its wafflecamp
  copy. Call sites use `logError` and friends and do not change.

## Env

| Variable | Scope | Purpose |
|---|---|---|
| `AXIOM_TOKEN` | server | Ingest token. Unset means Axiom is off. |
| `AXIOM_DATASET` | server | Target dataset. Unset means Axiom is off. |
| `NEXT_PUBLIC_AXIOM_ENABLED` | build | `true` turns on browser logs and web vitals through `/api/axiom`. |
| `NEXT_PUBLIC_AXIOM_LOG_LEVEL` | build | `debug` / `info` (default) / `warn` / `error` / `off`. |

`NEXT_PUBLIC_*` values are inlined at build time, so redeploy after changing them. Retire next-axiom's
`NEXT_PUBLIC_AXIOM_TOKEN`, `NEXT_PUBLIC_AXIOM_DATASET` and `NEXT_PUBLIC_AXIOM_INGEST_ENDPOINT` once
the new variables are set.

## Related

- [ADR-034](034-auth-app-sentry-instrumentation.md) — Sentry in apps/auth, unchanged
- [ADR-120](120-camp-sites-in-the-workspace.md) — camp websites consume only public contracts
- [Context decision 073](../../context/decisions/073-axiom-nextjs-sdk.md)

## Update 2026-12-25: edge ingest

The PlayaOS Axiom org runs on the `us-east-1` edge deployment and rejects ingest sent to
`api.axiom.co` with HTTP 400. `@axiomhq/js` has an `edge` client option but no env fallback, so
`readServerConfig` now reads an optional `AXIOM_EDGE` (for example `us-east-1.aws.edge.axiom.co`)
and both loggers pass it to `AxiomWithoutBatching`. Unset keeps the default endpoint.
