# Decision: API abuse controls — per-key rate limits, failed-auth throttling, edge firewall

## Context

Agentic attack frameworks probe APIs at machine speed: enumeration, key guessing, stolen-key exfiltration. The `/api/v1` limit was one 600/minute bucket per org, so one bad key could 429 the whole camp, and failed authentication was never throttled. Sign-in goes from the browser straight to Supabase Auth, so no PlayaOS server code sees it.

## Decision

- `/api/v1` counts per API key (`api_key_rate_limits`, one row per key, bucket and minute), default 600/minute, overridable per key with `api_keys.rate_limit_per_minute` (1–10,000; only the service role may set it, enforced by a trigger; camp-site keys: 3,000). A verified member token moves the request to a per-member bucket (300/minute) plus an all-members ceiling (5x the key limit), so anonymous traffic, one member and all members cannot lock each other out. Middleware `rateLimitByKey`; on a DB error or a check over 250 ms it counts in memory per instance instead of passing.
- `apiKeyAuth` throttles failed authentication per client IP (IPv6 per /64): 20 missing/malformed credentials, or 200 well-formed unknown keys, in 5 minutes, then 429 for the rest of the window. Keys this instance already validated skip the throttle. Client IP comes from `x-real-ip` then `x-forwarded-for` only. `/mcp` has the same throttle plus per-IP and per-account limits. Logs `api_key_auth_failed` / `api_key_auth_throttled` / `mcp_auth_failed`; Sentry messages on trip and on first per-bucket denial.
- An org may hold at most 10 active (not revoked, not expired) API keys. A trigger on `api_keys` (`api_keys_enforce_active_key_limit`) enforces it for every write path, serialized per org with an advisory lock; it raises 23514 `api_keys_active_key_limit`, which `createApiKey` maps to `ApiKeyLimitError` ("You can have at most 10 active API keys. Revoke one first."). Existing orgs above 10 keep their keys but cannot add more.
- `/api/v1/openapi.json` and `/api/v1/docs` are public: registered before the keyed routers, so they need no API key; every other `/api/v1` route still does. Both are limited to 60/minute per IP, and the spec is built once per instance and served with `Cache-Control` and an ETag.
- Deploy order: migration first, then the camp-site key UPDATE (by key hash, never the raw key), then the code.
- Sign-in throttling stays with Supabase Auth (CAPTCHA, rate limits, leaked-password protection), configured in the dashboard. Those settings are a hard gate for the rollout.
- Vercel Firewall per-IP rules and managed bot rules per project, log first, then deny.

See [ADR-136](../../docs/decisions/136-api-abuse-controls.md).

## Related

- [ADR-136](../../docs/decisions/136-api-abuse-controls.md)
- [Feature: Public API and embeds](../intent/feature-public-api-and-embeds.md)

## Status
- **Created**: 2026-12-25 (Phase: Build)
- **Status**: Accepted
