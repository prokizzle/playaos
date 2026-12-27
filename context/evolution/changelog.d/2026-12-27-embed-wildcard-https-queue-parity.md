## 2026-12-27 — Embed wildcard is https-only; producer-only analytics queue removed

- A camp key's subdomain wildcard (`*.example.com`) now admits only `https://` origins. An `http://` subdomain origin needs an exact allowlist entry. Applies to both the embed API CORS check and the embed key check, which share `isAllowedEmbedOrigin`.
- `@playa-os/queue` no longer lists an `analytics` queue: the process-queue worker never consumed it. The root `src/lib/analytics` track helper always sends directly. A new test fails if the Node producer names a queue the worker does not serve.
