# 034 — apps/auth Sentry instrumentation

**Status:** Accepted
**Date:** 2026-06-15
**PR:** #933

## Context

`apps/auth` (`auth.playaos.app`) deliberately shipped without an error
tracker (see prior convention in CLAUDE.md "apps/auth specifically: no
Sentry"). Errors surfaced only as tagged `console.error` lines in the
`playa-os-auth` Vercel runtime logs — and only for the few server paths
that logged. The sign-in surfaces (`SupabaseSsoCallback`,
`SupabaseAuthForm`) are **client components**: their failures did
`setError(message)` to render on screen and emitted nothing, so they were
invisible to all backend observability.

Two consecutive PKCE sign-in regressions (#927 PKCE verifier-not-found, #930
"invalid flow state") were diagnosed only because a user reported the
on-screen text. Without aggregation, grouping, or alerting, auth failures —
the most conversion-critical surface in the product — went unmonitored.

## Decision

Add `@sentry/nextjs` to `apps/auth` and reverse the "no Sentry" convention.

- **Client** (`src/instrumentation-client.ts`) — `Sentry.init` for browser
  errors plus `onRouterTransitionStart` for App Router navigation tracing.
  This is the Next 16 client hook (replaces the legacy
  `sentry.client.config.ts` that portal/platform predate).
- **Server** (`sentry.server.config.ts`, loaded by `src/instrumentation.ts`
  `register()` when `NEXT_RUNTIME === "nodejs"`) plus
  `onRequestError = Sentry.captureRequestError` for App Router server errors.
- **Build** — `next.config.ts` wrapped with `withSentryConfig`; sourcemap
  upload gated on `SENTRY_AUTH_TOKEN` (disabled in dev/CI without it).
  Sentry project defaults to `playa-os-auth`.
- **Call sites** — `captureException` on every auth failure
  (`exchangeCodeForSession`, password sign-in, sign-up, OAuth init, session
  check), each tagged `{ area: "auth", flow: <name> }`. `addBreadcrumb` at
  each flow start so a captured error carries the trail.

## Privacy: no session replay

Portal/platform enable `replayIntegration`. The auth app does **not**.
Login and sign-up screens carry passwords and emails; recording them — even
with Sentry's default input masking — is an unnecessary risk on the
credential surface. The auth app captures errors, breadcrumbs, and traces
only, with `sendDefaultPii: false` on both client and server so request
bodies, cookies, and IPs are never attached.

## Consequences

- `NEXT_PUBLIC_SENTRY_DSN` must be set in the `playa-os-auth` Vercel project
  for events to flow; it is build-time-inlined, so a redeploy is required
  after changing it. Unset DSN → `enabled: false`, a silent no-op (dev/test
  stay quiet).
- A new Sentry project (`playa-os-auth`) isolates auth events from
  `playa-os`; set `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` accordingly for
  sourcemap upload.
- CLAUDE.md updated: the "apps/auth specifically: no Sentry" guidance is
  replaced by the Sentry-now-wired note.

## PLA-1069 evidence — 2026-10-28

Live PLAYAOS-AUTH-E/5 records were informational verifier checks with a present cookie, rather than PKCE failures. Record successful checks as breadcrumbs to avoid new issue groups and unnecessary pre-navigation flushes. Missing verifier cookies remain warning messages with only cookie-count/presence diagnostics, flushed before navigation. Existing OAuth and SSO exception reporting is unchanged; actual verifier/exchange failures are not globally suppressed. See [authentication intent](../../context/intent/feature-authentication.md).

See [raw browser stack filtering](../../context/knowledge/anti-patterns/filtering-source-mapped-browser-stacks.md) for the related widget triage boundary.
