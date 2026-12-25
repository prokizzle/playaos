## 2026-12-25 — Replace next-axiom with the @axiomhq/nextjs SDK (ADR-137)

- `next-axiom` is removed from the root, `@playa-os/portal-infra` and `apps/wafflecamp`. `withAxiom` is gone from both `next.config.mjs` files, and with it the `/_axiom` rewrite.
- New `@playa-os/portal-infra/axiom/{logger,route,instrumentation,web-vitals,config,redact}`. `logError`, `logWarning`, `logInfo` and `logDebug` keep their signatures and now go through it.
- Axiom turns on per project with `AXIOM_TOKEN` + `AXIOM_DATASET` (server) and `NEXT_PUBLIC_AXIOM_ENABLED=true` (browser and web vitals). Without them nothing is sent, nothing is printed and nothing throws. Without Axiom, warn and info lines go to the console as before; tests stay quiet.
- Root, portal, platform and wafflecamp gain `POST /api/axiom`. Portal's `onRequestError` now reports to Axiom as well as Sentry, both after the E975 filter. Platform gains `src/instrumentation.ts` for the same. Sentry behaviour is unchanged.
- Credentials are redacted before ingest, in messages as well as fields: credential-named keys (`accessToken`, `code`, `otpCode`, `sessionId`, `jwt`, `signature`, …) and bearer tokens, JWTs and Axiom tokens anywhere in a string. Request errors carry no headers or query strings. Server events carry `vercel.{environment,region,deploymentId}`.
- `/api/axiom` is public in every app (portal and platform middleware included), rate-limited per IP, capped at 100 events / 64 KiB per batch (enforced while streaming), and keeps only the SDK's event keys.
- Default level is `info` (next-axiom defaulted to `debug`). Local dev still prints every level to the console. `logError` always writes `console.error`, in portal-infra and wafflecamp alike.
- Wafflecamp has a local copy in `src/lib/axiom/`, drops its `IS_LOCAL_DEV` workaround, makes `/api/axiom` public in place of `/_axiom`, and reports request errors to Axiom as well as Sentry.
- Before setting `AXIOM_TOKEN` on a project, check for a Vercel→Axiom drain: with both, every `logError` line is ingested twice (ADR-137, Consequences).
- Not changed: `services/api`, `apps/auth`, `apps/brc-pickleball-club`. They keep writing to stdout for the Vercel drain.
