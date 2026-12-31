## 2026-12-28 — Sentry org comes from env

- `SENTRY_ORG` no longer has a hardcoded default in any `next.config`. Source-map upload runs only when both `SENTRY_ORG` and `SENTRY_AUTH_TOKEN` are set; otherwise the build succeeds and skips the upload.
- Linear issue links in docs are now bare `PLA-NNNN` ids.
