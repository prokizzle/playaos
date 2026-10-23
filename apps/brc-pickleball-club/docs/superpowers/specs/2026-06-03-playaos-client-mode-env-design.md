# PlayaOS OAuth client mode — env-var scheme

**Date:** 2026-06-03
**Status:** Approved (design)
**Branch:** `nick/playaos-client-mode-env`

## Problem

BRC now has two PlayaOS OAuth clients for the admin flow:

- **Public / PKCE** (`9722eb74-56a6-49ee-b227-423aebceb57b`) — no client secret, no
  refresh tokens. Sessions expire at the idToken TTL.
- **Confidential** (`d8057ff9-27b9-4f28-ac96-826b196c91a7`, "Camp portal SDK") — has a
  client secret, issues refresh tokens so admins stay logged in across token-expiry.

The app stores only a single, type-agnostic pair — `NEXT_PUBLIC_PLAYAOS_CLIENT_ID` and
`PLAYAOS_CLIENT_SECRET` — so there is no way to tell from the env which physical client is
active, and switching between them means swapping opaque UUIDs by hand. This caused a
production outage: the env was pointed at the confidential client without that being
obvious, and a misconfigured redirect-uri allowlist surfaced as a generic "Sign-in failed."

There is also a **latent bug**: `app/api/auth/session/route.ts` sends
`PLAYAOS_CLIENT_SECRET` on the token exchange regardless of client type. The PlayaOS IdP
rejects a secret sent to a *public* client with `unexpected_secret` (HTTP 401), so the
current code cannot work against a public client even when correctly allowlisted.

## Goal

Make the active client explicit and switchable via env, with a single source of truth that
all three OAuth call sites consume, and send a client secret only when the active client is
confidential.

Non-goal: provisioning the confidential client's actual secret value (PlayaOS-side DB +
Vercel env value). Tracked separately.

## OAuth constraint

`authorize` (the `<PlayaOSLogin>` redirect) → `exchange` (`/api/auth/session`) → `refresh`
(`lib/playaos/session.ts`) must all use the **same** `client_id`. The exchange code the IdP
issues is bound to the client that authorized it, and a refresh token is bound to the client
that minted it. So exactly one client is "active" across all three sites at any time — this
is a selector, not two clients running concurrently.

## Env vars

```
# Which PlayaOS client the admin OAuth flow uses.
#   public       = PKCE-only, no client secret, no refresh tokens (sessions end at idToken TTL)
#   confidential = uses PLAYAOS_CONFIDENTIAL_CLIENT_SECRET, issues refresh tokens
# Default when unset: confidential.
NEXT_PUBLIC_PLAYAOS_CLIENT_MODE=confidential

# Public/PKCE client id.
NEXT_PUBLIC_PLAYAOS_PUBLIC_CLIENT_ID=
# Confidential client id.
NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID=
# Confidential client secret (server-only; required when mode=confidential).
PLAYAOS_CONFIDENTIAL_CLIENT_SECRET=
```

### Deprecated (migration fallback)

`NEXT_PUBLIC_PLAYAOS_CLIENT_ID` and `PLAYAOS_CLIENT_SECRET` remain read as fallbacks so prod
does not break before the new vars are set. Marked deprecated in `.env.example`; remove in a
later cleanup once the new vars are populated in all environments.

## Components

### `lib/playaos/oauth-client.ts` — client + server safe, NO secrets

Reads only `NEXT_PUBLIC_*`. Safe to import from the `sign-in` client component.

- `type ClientMode = "public" | "confidential"`
- `getClientMode(): ClientMode` — reads `NEXT_PUBLIC_PLAYAOS_CLIENT_MODE`; defaults to
  `"confidential"`; any value other than `"public"`/`"confidential"` falls back to the
  default (no throw — keep the public surface resilient).
- `getActiveClientId(): string | undefined` — returns the typed id for the active mode
  (`…CONFIDENTIAL_CLIENT_ID` or `…PUBLIC_CLIENT_ID`); if empty, falls back to the legacy
  `NEXT_PUBLIC_PLAYAOS_CLIENT_ID`.

### `lib/playaos/oauth-client.server.ts` — `import "server-only"`

- `getActiveClientCredentials(): { mode: ClientMode; clientId: string | undefined; clientSecret: string | undefined }`
  - `clientId` from `getActiveClientId()`.
  - `clientSecret`: confidential mode → `PLAYAOS_CONFIDENTIAL_CLIENT_SECRET` (fallback legacy
    `PLAYAOS_CLIENT_SECRET`); public mode → always `undefined` (never send a secret to a
    public client).

The `server-only` import guarantees a build error if this module is ever pulled into a
client bundle, keeping `PLAYAOS_CONFIDENTIAL_CLIENT_SECRET` off the browser.

## Call-site changes

1. **`app/sign-in/page.tsx`** — replace `process.env.NEXT_PUBLIC_PLAYAOS_CLIENT_ID` with
   `getActiveClientId()`. The "not configured" guard now triggers when the active id is
   missing.
2. **`app/api/auth/session/route.ts`** (exchange) — replace the module-level `CLIENT_ID` /
   `CLIENT_SECRET` with `getActiveClientCredentials()`; pass `clientSecret` straight through
   (already optional in the SDK call). Public mode → `undefined` → no `unexpected_secret`.
3. **`lib/playaos/session.ts`** (`refreshSession`) — replace the direct env reads with
   `getActiveClientCredentials()`. Behavior unchanged: refresh still requires a confidential
   secret; in public mode there is no secret and refresh is not attempted (public sessions
   have no refresh token, so this path isn't reached).

## Error handling

- Missing active client id → existing "Sign-in is not configured" guard on `sign-in`;
  exchange returns the existing `client-not-configured` (500).
- Confidential mode with no secret → exchange proceeds without a secret and the IdP returns
  `invalid_client`; surfaced as the existing `exchange-failed` reason + Sentry tag
  `kind:playaos, op:exchange-code`. No new error path needed.

## Testing / verification

No test framework. Verify:
- `npx tsc --noEmit` clean, `pnpm lint` clean, `pnpm build` succeeds.
- `server-only` boundary holds (build fails if the secret module is imported client-side).
- Manual: with `NEXT_PUBLIC_PLAYAOS_CLIENT_MODE=public` + public id (no secret), sign-in
  completes end to end; with `confidential` + id + secret, refresh tokens are issued.

## Rollout

1. Land code with legacy fallbacks (no env change required to keep prod working).
2. Set the new vars in Vercel (prod + preview + local `.env.local`).
3. To unblock immediately: `NEXT_PUBLIC_PLAYAOS_CLIENT_MODE=public` +
   `NEXT_PUBLIC_PLAYAOS_PUBLIC_CLIENT_ID=9722eb74…`. Switch to `confidential` once that
   client's secret is provisioned.
4. Later cleanup PR: drop the legacy `NEXT_PUBLIC_PLAYAOS_CLIENT_ID` / `PLAYAOS_CLIENT_SECRET`
   fallbacks.
