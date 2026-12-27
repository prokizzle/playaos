## 2026-12-27 — Google OAuth state signed with its own secret

- Google OAuth state tokens (platform org connect, portal-data `signState`/`verifyState`) are now signed with `GOOGLE_OAUTH_STATE_SECRET` instead of `GOOGLE_CLIENT_SECRET`. The secret is set on `playa-os-platform` and `playa-os-portal` (production and preview). Local dev needs it in `.env.local` (see `.env.example`).
- A connect flow started before the deploy and finished after it fails once and must be retried (state lives at most 10 minutes).
