# Anti-pattern: Liveness probe pointed at an authenticated page

## What not to do

Point an uptime monitor's `GET` at the app's *entry* URL (`/`, `/login`) and treat
its answer as "the service is up". On a multi-tenant app that URL is not a
liveness check — it is a request: middleware runs, the session is (not) resolved,
the router redirects cross-app, and the page that finally renders queries the
database for branding. Every hop in that chain becomes a way for a *slow*
dependency to be reported as *downtime*.

The failure signature is easy to misread: Sentry reports
`timeout - Request timed out` with `Status Code: None` — no 5xx, no stack trace,
nothing in the app's error stream to grep for. It reads like the domain is dead.

## How it showed up here

`PLAYA-OS-13` ("Downtime detected for https://brc-pickleball-club.playaos.app",
232 events, 2026-06-30 → 2026-09-03). The camp monitor polled
`GET https://brc-pickleball-club.playaos.app/` every 60 s with a 10 s timeout and
a downtime threshold of 3. For an unauthenticated probe, `/` fans out to:

```
portal middleware (Supabase session attempt)
  → 307 /login?redirect=%2F              (portal SSR)
    → 307 auth.playaos.app/c/<slug>/login (auth SSR + org-branding DB read)
```

96 of 100 sampled events were exactly-10 s timeouts. The 2026-08-06→07 run of
consecutive timeouts is the Supavisor pooler exhaustion tracked as PLA-1158,
whose own report names the same two hops (`PLAYAOS-AUTH-A`, `PLAYA-OS-PORTAL-B`).
A 15 s pool-checkout wait can never answer inside a 10 s probe budget, so the
camp was paged as *down* while the app was merely *slow*.

Companion mistake on the app side: an unauthenticated route that renders a page
which reads the database on the critical path, with no fallback and no bound —
that is what converts DB latency into "the site is down".

## Fix

1. Point liveness probes at a dedicated health route on the same host
   (`<slug>.playaos.app/api/health`): public, single hop, no auth, no DB — it
   still proves DNS, TLS, Vercel routing and org-from-host resolution.
   `apps/portal`, `apps/auth`, `apps/platform` and `apps/status` all expose
   `/api/health`; the middleware's `PUBLIC_ROUTES` keeps the portal one public.
2. Keep the probe budget and the dependency's own timeout coherent. A 10 s check
   over a dependency that can wait 15 s is a guaranteed false positive.
3. Cover the functional path (does the login chain actually render?) with
   something whose budget matches, not with the liveness probe.
4. Pin the contract in tests so the probe path cannot silently move behind auth:
   `apps/portal/src/middleware.test.ts` asserts `/api/health` is served without a
   session lookup or refresh call, and that `/` redirects to `/login` (the chain
   a probe must not be asked to follow).
