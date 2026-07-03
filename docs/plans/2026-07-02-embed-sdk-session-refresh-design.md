# PLA-806 — Embed SDK session refresh

## Problem

The Embed SDK issues a 15-minute ES256 "embed JWT" via `openAuthPopup(campKey)` and stores it in memory only (`auth-state.ts`). There is no expiry tracking and no refresh: `getToken()` blindly returns the same string forever, so ~15 minutes into a session every widget API call starts 401-ing. We need to keep the embedded session alive without forcing a fresh login every 15 minutes — from a **third-party origin** (e.g. `camp-site.org`) where the `.playaos.app` Supabase session cookie is not readable.

## Current state

- `openAuthPopup` opens a top-level `auth.playaos.app/embed/authorize` popup, which reads the first-party Supabase cookie, calls `authorizeEmbed()` (validates camp_key + origin + profile, mints a 900s JWT), and `postMessage`s `{type:"PLAYAOS_AUTH", token, profileId}` back. The SDK stores token + profileId in module memory (`auth-state.ts`).
- `getToken()` is **synchronous** and has zero expiry awareness — that is the core gap.
- No `exp` is tracked or returned; the popup only posts `{token, profileId}`.
- Memory-only storage is deliberate: no persistence, no cross-origin reads, blast radius bounded to a single page view and ≤15 min.

## Approaches considered

| Approach | Key tradeoff |
|---|---|
| **A. Hidden iframe → auth.playaos.app** silent refresh | Depends on reading the `.playaos.app` cookie from a **partitioned third-party context** — blocked by Safari ITP & Firefox TCP. Invisible-fails for a large user share; also needs framing relaxed on the auth route (clickjacking). **Disqualified.** |
| **B. Re-invoke existing popup on a user gesture** *(chosen)* | Top-level popup = first-party, so it sidesteps 3P-cookie blocking; reuses validated flow, no new backend, free revocation re-check. Cost: cannot fire on a bare timer (popup blockers + gesture requirement); ~1s flash. |
| **C. Long-lived opaque refresh token via CORS `POST /embed/refresh`** | The only truly gesture-free silent option. But reverses the memory-only/bounded posture by putting a long-lived, self-renewing credential on an untrusted page (XSS/3P-script exfiltration is fundamental). Highest complexity: new table, first CORS surface in the auth app, rotation + reuse-detection. **Deferred.** |

## Decision + rationale

**Adopt Approach B**: add expiry tracking to `auth-state.ts`, and refresh by re-invoking `openAuthPopup` **on a user gesture** — reactively on a 401, and proactively when the token is within its expiry buffer at interaction time. Explicitly reject Approach A. Keep Approach C on the shelf as an opt-in only if gesture-free silent refresh becomes a hard product requirement (see Open questions).

Why: the token lives in JS memory on a page the camp controls. A long-lived refresh token there converts a bounded 15-min exposure into a persistent, self-renewing compromise — a bad trade for pure UX polish. Because storage is already memory-only, a page reload re-popups regardless, so "silent mid-session refresh" only ever benefited a single active page view; the practical delta between C and B is small. B reuses the already-validated flow (zero new backend/DB/CORS), and the top-level popup is first-party, so it is the one refresh path that actually works across Safari/Firefox/Chrome under current cookie rules.

## How it works

**1. Expiry tracking (`auth-state.ts`)**
- Extend state to `{ token, profileId, expiresAt }`.
- `setToken` decodes the JWT `exp` claim (base64url of the middle segment) and stores `expiresAt` as ms. Do **not** trust wall-clock alone; the `exp` claim is authoritative. As a belt-and-suspenders, also accept an optional `expiresAt` posted alongside the token.
- Add `isExpiring(bufferSec = 60): boolean` (`expiresAt != null && Date.now() >= expiresAt - bufferSec*1000`) and `isExpired()`.
- `getToken()` stays synchronous (no SDK breaking change) — it just returns the in-memory token; expiry is consulted by the refresh trigger, not by `getToken`.

**2. postMessage the exp (`authorize-client.tsx` + `actions.ts`)**
- `authorizeEmbed` already knows the TTL (900); return `expiresAt` (or `ttlSeconds`) in `AuthorizeResult`.
- `authorize-client` posts `{type:"PLAYAOS_AUTH", token, profileId, expiresAt}`. `openAuthPopup`'s handler passes `expiresAt` into `setToken`. (Backward-compatible: field is optional; SDK falls back to decoding `exp`.)

**3. Refresh trigger (SDK, `auth.ts`)**
Refresh is **gesture-driven** — a popup cannot open from `setTimeout` (blocked without user activation). Two entry points:
- **Reactive (mandatory):** wrap the SDK's authed fetch so a `401` clears auth and, on the *next* user action, re-runs `openAuthPopup`, then retries once. This is the safety net for tabs that slept or sat idle past expiry.
- **Proactive (nice-to-have):** at the start of any user-gesture handler that will call the API, if `isExpiring()`, call `openAuthPopup` **synchronously inside that gesture** (no `await` before `window.open`, or Safari drops the activation) to refresh ahead of the 401.
- **Single-flight guard:** a module-level `refreshInFlight: Promise<string> | null` so concurrent callers dedupe onto one popup (`window.open` reuses the `"playaos-auth"` window name, but the listener/promise logic must not double-attach).

**4. Happy path**
Popup mounts → `authorizeEmbed()` reads the live first-party Supabase cookie → mints a fresh 900s JWT → posts token+exp → SDK `setToken` → popup auto-closes. Trim the current `500ms` mount delay and `1000ms` pre-close delay for refresh mode so the flash is ~1s, not ~1.5–2s.

**5. Error / fallback**
- **Dead Supabase session** (`"Not authenticated"`): popup falls through to the existing login form; user re-authenticates; flow completes as today.
- **Popup blocked:** `openAuthPopup` already rejects; surface an SDK "click to continue" affordance rather than silently failing.
- **Refresh never succeeds:** state is left unauthenticated so the next gesture re-triggers the popup — no stale-token loop.

## Security notes

- **Preserves the deliberate posture:** token stays memory-only, TTL stays **900s** (`MAX_TTL_SECONDS` caps it anyway — do not raise it). No long-lived secret is introduced.
- **Revocation for free:** every refresh re-runs `authorizeEmbed`, which re-checks `campKeys … isNull(revokedAt)` and re-verifies the profile-in-org; a revoked key, removed member, or Supabase logout kills refresh within ≤15 min. Note the residual limit: `verify.ts` is stateless (no denylist), so an already-issued JWT is valid until its `exp` regardless — revocation latency floors at the TTL.
- **postMessage guards unchanged and must stay:** `event.origin === PLAYAOS_AUTH_POPUP_ORIGIN` **and** `event.source === popup`. The refresh path reuses `openAuthPopup` verbatim, so these hold.
- **Pre-existing bug to fix in this work:** the path-wildcard branch of the origin allowlist in `embed/authorize/page.tsx` uses `normalizedOrigin.startsWith(o.slice(0,-2))`, so `https://example.com/*` matches `https://example.com.evil.com` (prefix bypass). Tighten to a boundary check or drop path-wildcards; exact and `*.` branches are fine.
- **Consider `aud`/origin binding:** since the token sits on an untrusted page, binding the JWT to `camp_key`+origin (an `aud` claim, checked in `verify.ts`) prevents a token minted for camp A from replaying against camp B. Cheap to add here; see Open questions.
- **What we explicitly avoid:** Approach C's refresh token would let an XSS/third-party script on the camp page mint fresh JWTs indefinitely from an attacker server (Bearer+CORS is browser-enforced only). Not shipping it keeps that door closed.

## Decisions (confirmed 2026-07-02)

- **Approach B (popup-refresh)** — silent refresh-token endpoint (C) is *not* built; a ~1s popup flash on refresh is acceptable, and gesture-free silent refresh is not a hard requirement.
- **Proactive + reactive** — refresh proactively when near-expiry at a user gesture, *and* reactively retry once on a 401.
- **Security hardening folded into PLA-806**: fix the `page.tsx` path-wildcard origin prefix-bypass. On implementation we found the embed JWT **already sets `aud = orgId`** (`apps/auth/src/lib/jwt.ts`) and `verify.ts` checks it — cross-camp replay is already blocked (camp = org), so no new `aud` claim is needed; the origin-bypass fix is the substantive hardening this PR adds.
- **No DB-backed per-token revocation** — 900s TTL + per-refresh `authorizeEmbed` re-check is sufficient; revocation latency floors at the TTL, accepted.
