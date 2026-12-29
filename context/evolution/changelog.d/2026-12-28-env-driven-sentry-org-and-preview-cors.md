## 2026-12-28 — Sentry org and preview CORS suffix come from env

- `SENTRY_ORG` no longer has a hardcoded default in any `next.config`. Source-map upload runs only when both `SENTRY_ORG` and `SENTRY_AUTH_TOKEN` are set; otherwise the build succeeds and skips the upload.
- `services/api` trusts Vercel preview origins only when `PLAYAOS_PREVIEW_HOST_SUFFIX` is set (shape `-<team>.vercel.app`). Unset or malformed = no preview origin is reflected.
- Linear issue links in docs are now bare `PLA-NNNN` ids.
