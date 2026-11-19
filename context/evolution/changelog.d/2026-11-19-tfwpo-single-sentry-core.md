## 2026-11-19 — One @sentry/core in the platform runtime (playa-tfwpo)

- New `scripts/ci/single-sentry-core-version.test.mjs`. It fails when the Sentry SDKs used directly by the root app, `apps/auth`, `apps/platform`, `apps/portal`, `packages/portal-infra` or `services/api` resolve more than one `@sentry/core`. Sentry's client lives on a global carrier keyed by that version. A split would mean `logError` (`@sentry/nextjs`) in `services/api` jobs finds no client, and the error is dropped silently.
- The camp sites, the Expo app and transitive copies (sanity's `@sentry/react` 8.x) are outside the check: they run in their own processes.
- Dependabot gains a `sentry` group (`@sentry/*`, minor/patch only) above the production/development groups, so every Sentry package bumps in one PR.
- Not changed: any Sentry version or initialisation.
