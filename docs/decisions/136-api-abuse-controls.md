# ADR-136: API abuse controls: per-key rate limits, failed-auth throttling, edge firewall

**Status**: Accepted (code layers); edge firewall rollout pending
**Date**: 2026-12-25

## Context

Agentic offensive frameworks (ARTEX and similar; CISA, Microsoft and F5 alerts, Nov–Dec 2026)
attack internet-facing apps and APIs at machine speed: path and OpenAPI enumeration, password
spraying, OAuth misconfiguration probing, injection, SSRF and IDOR, and abuse of stolen API keys
and session tokens for data exfiltration.

Before this change PlayaOS had:

- One flat per-org limit on `/api/v1` (600 requests/minute, `rate_limits`, set when the plan model
  was removed earlier in the same PR). One leaked key, a runaway script, or a member surge on a
  camp website drew on the org's one budget, so any of them could 429 every other caller in the
  camp, including its website.
- No throttle on failed authentication. A request with an unknown well-formed key costs one indexed
  database lookup (pool of 3 per instance) and returns 401, without limit; the limiter ran only
  after a key was accepted. 401s were not sent to Sentry and no log line carried the client IP.
- In-memory per-IP limits on `/api/public/*` and `/mcp` (60/minute) that read the client IP from
  the first `x-forwarded-for` entry.
- No custom Vercel Firewall configuration on any project (default DDoS mitigation only).

Sign-in does not pass through PlayaOS server code. `apps/auth` calls Supabase Auth from the
browser (`signInWithPassword`, `signInWithOtp`/`verifyOtp`, OAuth), straight to
`*.supabase.co/auth/v1`. A sprayer never touches `auth.playaos.app`, so neither app code nor a
Vercel Firewall rule there can throttle credential spraying or OTP guessing.

## Decision

### 1. Per-API-key rate limit (services/api, `@playa-os/db`)

- The bucket is the API key, not the org. `public.api_key_rate_limits (key_id, bucket,
  window_start, request_count)`, fixed 1-minute windows, one atomic multi-row
  `INSERT ... ON CONFLICT DO UPDATE` per request (buckets sorted by name, so concurrent upserts
  lock rows in the same order), purged every minute by the `cron-api-key-rate-limits-cleanup`
  pg_cron job. `key_id` cascades on key delete. RLS on with no policy; every browser grant revoked
  (`20261225120000_api_key_rate_limits.sql`).
- `api_keys.rate_limit_per_minute integer NULL CHECK (BETWEEN 1 AND 10000)`. `NULL` means the
  default, `DEFAULT_KEY_REQUESTS_PER_MINUTE` = 600. There is no "unlimited" option.
- **Only the service role may set it.** `authenticated` (and `rls_client`, which inherits it)
  keeps table-level INSERT/UPDATE on `api_keys`, gated by super_admin RLS policies, and a new
  column inherits table-level privileges. A column REVOKE cannot carve one column out of a
  table-level grant, and a table-level REVOKE would strip the column ACLs other code relies on. So
  a `BEFORE INSERT OR UPDATE` trigger (`api_keys_guard_rate_limit_per_minute`) raises
  `42501` when a non-null value is inserted, or the value changes, unless `current_user` is
  `postgres`, `service_role` or `supabase_admin`. Without it, a stolen super_admin session could
  PATCH its key to 10,000/minute (or mint keys with any limit) straight through PostgREST.
- **Buckets per request** (all scoped to the key, so one key never touches another's):
  - No member token, or one that does not verify: the key's own bucket (`key`), at its limit.
    This is org-level and anonymous traffic, including a camp website's public pages.
  - `X-PlayaOS-Member-Token` with a valid signature (`verifySupabaseJwt`, local JWKS, no DB):
    that member's bucket (`member:<sub>`, `DEFAULT_MEMBER_REQUESTS_PER_MINUTE` = 300) **and** a
    ceiling on all members of the key together (`members`, `MEMBERS_CEILING_MULTIPLIER` = 5 times
    the key's limit). Both are counted in the same statement; the first one over denies.
  - So anonymous traffic through a camp site cannot use up its signed-in members' capacity, one
    member cannot use up the others', and a member surge does not 429 the site's anonymous pages.
    The members ceiling exists because rate limiting runs before `memberAuth` checks that the
    token's account belongs to the org: anyone can sign up for an account, so without a ceiling a
    stolen key plus self-made accounts would multiply its limit. The verification result is
    cached on the request context and reused by `memberAuth`.
- `checkRateLimit(keyId, limit | buckets)` takes the limits as parameters. `rateLimitByKey`
  resolves them from `validateApiKey` (which returns `keyId` and `rateLimitPerMinute`) and keeps a
  per-instance deny cache keyed by key and bucket.
- **When the check fails or is slow** (over 250 ms; the pool is 3 connections per instance and
  sets no statement timeout), the request is counted in an in-memory per-instance window with the
  same limits instead of passing unchecked. A saturated pool is exactly when the limit matters.
  The failure logs `rate_limit_check_failed` (`reason` `timeout` | `error`) and sends a Sentry
  exception with its own tag `area:rate_limit_check` and fingerprint `rate-limit-check-failed`,
  at most once per 10 s per instance. A timed-out upsert still finishes in the background.
- The first denial per bucket per window per instance sends one Sentry message,
  `api_key_rate_limited` (fingerprint `api-key-rate-limited`, tag `area:rate_limit`, extra
  `bucket` = `key` | `members` | `member`; never the member's id).
- `rate_limits` is no longer used. It is dropped with its cron job by
  `20261225190000_drop_plan_stripe_schema.sql` ([ADR-138](./138-drop-plan-and-stripe-schema.md)).

### 1b. At most 10 active API keys per org

- Per-key limits let a super_admin, or a stolen super_admin session, mint N keys for N times the
  limit. **Decision: an org may hold at most 10 active API keys** (`MAX_ACTIVE_API_KEYS_PER_ORG`
  in `packages/db/src/api-keys.ts`). "Active" is what `validateApiKey` accepts: `revoked_at IS
  NULL` and `expires_at` is null or in the future. Revoked and expired keys do not count.
- Enforced in Postgres, so every write path is covered (dbAdmin, dbRls, PostgREST): trigger
  `api_keys_enforce_active_key_limit` (same migration), `BEFORE INSERT OR UPDATE OF revoked_at,
  expires_at, org_id`. It fires on an insert and on an update that makes a key active again
  (clearing `revoked_at`, moving `expires_at` into the future) or moves it to another org; renaming
  or re-scoping an active key is not affected. It raises SQLSTATE `23514` (check_violation) with
  constraint name `api_keys_active_key_limit` and the message `api key limit reached: an
  organization may have at most 10 active keys`.
- Concurrency: the trigger takes the two-key `pg_advisory_xact_lock(hashtext('api_keys_active_key_limit'),
  hashtext(org_id::text))` before counting, so two parallel inserts at 9 serialize and only one
  passes (the second's count, a new snapshot under READ COMMITTED, sees the first's committed row).
  This holds only under READ COMMITTED, which every app path uses; a REPEATABLE READ or
  SERIALIZABLE writer keeps its old snapshot after the wait. An `INSERT ... ON CONFLICT DO UPDATE`
  on `api_keys` is refused at the cap even when it would resolve to an update (the BEFORE INSERT
  trigger runs on the proposed row first); no app code upserts keys. The
  function is `SECURITY DEFINER` with `search_path = ''`, so the count sees every key in the org,
  not just the rows the caller's RLS policies expose; EXECUTE is revoked from browser roles.
- `createApiKey` maps that error to `ApiKeyLimitError`; the platform Developer page shows "You can
  have at most 10 active API keys. Revoke one first." instead of a generic failure. It is the only
  application path that creates keys.
- Existing data: the trigger checks only new writes. An org that already has more than 10 active
  keys keeps them; it just cannot add one until it is back under the cap. Until the code half ships,
  the old Developer page shows its generic "Something went wrong" for the 11th key.
- An org-wide aggregate bucket was the alternative; it was not chosen because it would bring back
  the cross-key lockout this ADR removes.

### 1c. The OpenAPI spec and Swagger UI are public

- **Decision: `GET /api/v1/openapi.json` and `GET /api/v1/docs` need no API key.** The spec
  describes the public REST contract that the published `@playaos/api-client` SDK and
  `apps/docs` already expose; hiding it bought nothing.
- They are registered on `v1Router` before the domain routers. Each router mounts at `/` with
  `use("*", ...withApiKey())`, and Hono runs handlers in registration order, so these two answer
  before any key middleware. Nothing else moved: every other `/api/v1` path (including
  look-alikes such as `/api/v1/openapi.json/x`) still answers 401 without a key
  (`services/api/src/routes/v1/__tests__/public-spec.test.ts`).
- Because they are anonymous, they carry their own abuse controls. Both share one per-IP limiter
  (`publicRateLimit`, 60/minute, the same as `/api/public/*`). The spec (about 1.7 MB, from about
  70 routers) is built once per instance, on the first request, when every router is mounted, and
  served with `Cache-Control: public, max-age=300` and an ETag (`If-None-Match` answers 304).
- The failed-auth throttle no longer special-cases those two paths: they no longer produce 401s.

**First-party camp-site keys** (`apps/wafflecamp`, `apps/brc-pickleball-club`) get a higher
limit by setting `rate_limit_per_minute` on their key row. With member buckets, the key bucket now
carries only the site's anonymous and org-level calls (the public `/schedule/<token>` page makes
1–2 per view; `/apply` and `/book/<slug>` make none under `playaos`), and signed-in members draw
on the members ceiling. Sizing the members side: each proxied member request costs 2 API calls and
an idle visible member tab polls 8 proxied requests/minute (two 15 s `useVisiblePolling` loops),
so 16 calls/minute per open tab, 300/minute per member allows about 18 open tabs for one person,
and at 3,000 the members ceiling of 15,000/minute covers about 900 idle open tabs. 3,000 on the
key bucket also caps a stolen camp-site key's anonymous use at 50 requests/second.

### Deploy order (expand, then contract)

Merging to `main` applies Supabase migrations and starts the Vercel builds at the same time, and
`validateApiKey` reads `api_keys.rate_limit_per_minute` on every request.

1. Merge `20261225120000_api_key_rate_limits.sql` on its own first. It takes an ACCESS EXCLUSIVE
   lock on `api_keys` with `lock_timeout = '2s'`, so it can fail under load; re-run if it does.
   Old code is unaffected by it (explicit column list; never touches the new table).
2. Confirm it applied in prod (read-only `list_migrations`).
3. Set the camp-site keys' limit (required, before step 4; until then they get the default 600).
   Never paste the raw key into the SQL editor, where it can persist in history and logs. Hash it
   locally and match on the hash:

   ```bash
   printf %s "$PLAYAOS_API_KEY" | shasum -a 256 | cut -d' ' -f1
   ```

   ```sql
   UPDATE public.api_keys
   SET rate_limit_per_minute = 3000
   WHERE key_hash = '<hex from above>' AND revoked_at IS NULL
   RETURNING id, org_id, name, rate_limit_per_minute;
   ```

   Record the returned key ids (not the secrets) in the release notes, and verify with
   `SELECT id, rate_limit_per_minute FROM public.api_keys WHERE id IN (...)`. The SQL editor runs
   as `postgres`, which the trigger allows.
4. Merge the code.

As a safety net if the order is broken, `validateApiKey` survives a missing column: on SQLSTATE
`42703` naming `rate_limit_per_minute` it retries without the column (limit `NULL`, the default)
and does not retry the column for 60 s. Remove that fallback in a follow-up once the column is in
prod.

### 2. Failed-auth throttle (services/api)

- `apiKeyAuth()` counts authentication failures per client IP bucket, in two classes:
  - **missing or malformed credentials** (no or non-Bearer `Authorization`, not a `pk_live_`
    key): 20 within 5 minutes and the IP gets 429 + `Retry-After` for the rest of the window,
    answered before any database lookup;
  - **well-formed keys that are unknown, revoked or expired**: a second, higher threshold of 200
    within 5 minutes. Below it, a well-formed key from a throttled IP is still validated (one
    indexed lookup). This keeps a stale key on a shared Vercel egress IP (another tenant, or one
    of our sites mid-rotation) from locking out a valid camp-site key on instances that have not
    seen it yet, which is what happens during scale-out under a surge.
- Database errors do not count. `/api/v1/openapi.json` and `/api/v1/docs` are public (section
  1c), so they never reach the key check.
- State is in memory, per instance, shared by every router mount, bounded (10,000 IP buckets;
  oldest evicted). A key this instance has already validated, kept as its SHA-256 hash for 10
  minutes, skips the throttle.
- Logs: `api_key_auth_failed` (warn; `reason` `missing_header` | `malformed` | `invalid`, `ip`,
  `ipBucket`, `method`, `path`, `failures`, `keyFailures`, `requestId`; never the key) on each
  counted failure; `api_key_auth_throttled` (warn) with `phase: "tripped"` and `scope`
  (`credentials` | `keys`) once when an IP reaches a limit, and `phase: "rejecting"` on the first
  and every 100th refusal after that. The trip also sends one Sentry message,
  `api_key_auth_throttled` (fingerprint `api-key-auth-throttled`, tag `area:auth_throttle`).
- Timing: the throttled path answers without a lookup, but its 429 already says so, and it does
  not depend on whether the key exists.
- **Client IP** for every per-IP limiter (`/api/public`, `/mcp`, this throttle) comes from
  `services/api/src/lib/client-ip.ts`: `x-real-ip`, then the first `x-forwarded-for` entry. Vercel
  documents both as overwritten, so a client cannot spoof them. `x-vercel-forwarded-for` is not
  read: Vercel does not document it as overwritten, and if a client-sent value survived, a random
  value per request would bypass every per-IP control.
- **IPv6 is bucketed by /64** (`ipBucketKey`): a single VPS gets a whole /64, so per-address
  buckets would give an attacker 2^64 of them and evict real entries from the bounded maps.
  IPv4-mapped IPv6 is treated as the IPv4 address.

### 2b. Public MCP route (`/mcp`)

`/mcp` is a Next route outside the Hono pipeline, so it has its own guards
(`app/mcp/route.ts`):

- Per IP (IPv6 /64), before authentication: 60/minute without an `Authorization` header,
  1,200/minute with one. Hosted MCP clients (claude.ai and ChatGPT connectors) call from shared
  provider egress IPs, so a tight per-IP limit would make all their users share one bucket.
- Per account, after the bearer verifies: 120/minute, keyed by Supabase user id.
- Failed-auth throttle (`lib/mcp-auth-guard.ts`, its own instance of the same throttle):
  `pk_user_*` failures count as well-formed keys (200 / 5 min), other credentials that are neither
  a `pk_user_` key nor a JWT count against the 20 / 5 min threshold. Missing credentials (OAuth
  discovery is unauthenticated by design) and JWT failures (local verification; expired OAuth
  tokens are routine) are not counted. Every 401 that carried a credential logs `mcp_auth_failed`
  (`reason` `pk_user` | `jwt` | `other`, `ip`); a trip sends the same Sentry message as the API's
  throttle with tag `surface:mcp`. The first 429 per bucket per window logs `mcp_rate_limit_hit`.

### 3. Sign-in throttling stays in Supabase Auth

**These settings are a hard gate for the abuse-controls rollout**: it is not complete until they
are on in production. None of them is in place as of this ADR. No app-side sign-in throttle: no PlayaOS server code sees a sign-in attempt. The controls are the
Supabase project's own, set in the dashboard (not in this repo; `supabase/config.toml` covers
local only). Recommended production values for project `exampleprojectrefaaa`:

- **CAPTCHA protection on** (Turnstile), with `NEXT_PUBLIC_TURNSTILE_SITE_KEY` set on
  `playa-os-auth` so the form sends a token. This is the control that stops a scripted browser.
- **Rate limits** (Authentication → Rate Limits): sign-ups and sign-ins 30 per 5 minutes per IP
  (the default; lower to 15 if no legitimate shared-NAT traffic); token verifications (OTP and
  magic link) 30 per 5 minutes per IP; token refreshes 150 per 5 minutes per IP (default); emails
  sent at the custom-SMTP rate, at most 30/hour; anonymous sign-ins off.
- **OTP**: 6 digits, expiry at most 600 s; minimum interval between OTP sends 60 s.
- **Leaked-password protection on** (HaveIBeenPwned), minimum password length 10.
- `POST /oauth/token` on `auth.playaos.app` forwards to Supabase server to server without the
  client IP, so Supabase's per-IP limits put every caller of that route into one Vercel-IP bucket.
  The edge rule below on that route is the per-IP control.

### 4. Edge: Vercel Firewall (per project; plan-limited)

On Pro without Priority, rate-limit rules key on `ip` or `ja4` only, OWASP CRS is unavailable, and
team-level shared rules are Enterprise-only, so each project gets its own config. Rollout is log
first, then deny, published by a person after reviewing the `vercel firewall diff`:

- Per-IP `rate_limit` rules: `api.playaos.app` `/api/v1` and `/api/embed/v1` (generous, because
  the per-key limiter is the real control and camp sites share egress IPs), `/mcp`,
  `/api/public`; `auth.playaos.app` `/oauth/token`, `/api/auth/v1/*`, `/api/admin/*`; public
  booking and apply routes. Webhook routes are excluded.
- Bot Protection in log mode on browser-facing projects; not on `playa-os-api` (it challenges
  non-browser clients). AI Bots deny on marketing. Never `challenge` on API, MCP, OAuth or webhook
  routes.
- No IP allowlists for first-party traffic: Vercel egress IPs are shared between customers.
- Keyed `/api/v1` traffic gets one backstop per IP (9,000/minute, above every first-party caller
  that can share an egress IP) until a secret edge-token bypass ships; keyless `/api/v1` is also
  counted per JA4 fingerprint so IP rotation from one toolchain collapses into one bucket. Pro has
  no response-code condition, so the edge cannot count 401s specifically.
- No persistent (project-wide IP block) actions on api, auth, waffles-admin or brc: a camp shares
  one Starlink/CGNAT IP on playa, and waffles-admin serves the mobile app's `/api/member/*`.
- Anonymous camp-site pages that render through the camp key (`/schedule/<token>`, plus waffles
  `/apply` and `/book/<slug>`) are limited to 60/minute per IP and enforced from day one, not
  logged first.

Raw 401/429 burst monitors go in Axiom on the existing Vercel log drains (every project already
has one), not in a new drain.

## Consequences

- One key's flood no longer locks out its camp, and on a camp-site key anonymous traffic, one
  member, and all members are separate buckets. A stolen key is capped at its own limit (at most
  10,000/minute, settable only by the service role).
- Unknown-key floods and unauthenticated path enumeration from one IP (or /64) cost at most 20
  lookups (malformed) or 200 lookups (well-formed) per 5 minutes per instance, and produce one
  Sentry event per burst.
- Every keyed request now does one database upsert before the handler, where the old unlimited
  path did none. It is bounded at 250 ms and degrades to in-memory counting; watch pool waits and
  p95 latency after deploy.
- Sentry alert rules on `api_key_auth_throttled`, `api_key_rate_limited` and
  `rate-limit-check-failed` give burst alerts. Creating them is a dashboard step, not in this PR.
- In-memory throttles are per instance and evaporate on cold start. They shed load and give
  signal; they are not a quota. Wide IP rotation is the edge's job (JA4 rule, backstop).
- The per-org kill switch (`ORG_REQUESTS_PER_MINUTE = null`) is gone. Mitigation for a wrongly
  denied key is a higher `rate_limit_per_minute` on that key.

## Open questions

None. The per-org ceiling (section 1b, 10 active keys) and the public spec (section 1c) were
decided on 2026-12-25.

## Related

- [ADR-046](./046-stripe-billing-architecture.md) (plan model removal update)
- [ADR-054](./054-api-paradigm-rest-canonical-trpc-frozen.md)
- [Feature: Public API and embeds](../../context/intent/feature-public-api-and-embeds.md)
