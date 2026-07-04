# Embed `<playaos-dues>` Slice 2 — member popup-auth gate + paid-status design

**Date:** 2026-07-04
**Issue:** [PLA-820](https://linear.app/feelingmindful/issue/PLA-820)
**Status:** Approved — ready for implementation plan.
**Related:** ADR-040 (embed-dues-givebutter-wrap), PLA-803 (Slice 1 component, done), PLA-806 (embed session-refresh + origin allowlist, done), PLA-394 (popup OAuth, done), PLA-777 (dues `paymentStatus` filter, done).

## Problem

Slice 1 shipped `<playaos-dues>` as a **fully anonymous** Givebutter-widget renderer: it takes only a `camp-key`, fetches public config, and mounts payment widgets — no member identity. ADR-040 §deferred explicitly parked "member popup-auth gating + paid-status display" for a follow-up; that follow-up is this ticket.

Every building block exists but is **unwired**: the popup-auth + in-memory session + PLA-806 refresh primitives (`packages/embed-sdk/src/auth.ts` / `auth-state.ts`) are exported from the SDK yet never called by the element; and `getDuesStatus` + the `user_payment_status` view can already answer "is this member paid?" but only via the **secret-API-key** `GET /dues` (`dues:read` scope). There is **no member-facing embed endpoint** that returns the popup-authenticated member's own paid status (the `embed/` route tree has none; `embed/members.ts` only does `PUT /self`).

## Current state (what exists — do not rebuild)

| Piece | Location | Notes |
|---|---|---|
| `<playaos-dues>` element | `packages/embed-sdk/src/index.ts:106` (`PlayaosDuesElement`) | anonymous; only `camp-key` attr; injects Givebutter widgets into shadow DOM; no auth, no status |
| popup-auth + session | `packages/embed-sdk/src/auth.ts` (`openAuthPopup`, `ensureFreshToken`, `refreshAuth`), `auth-state.ts` (in-memory token, `exp` tracking) | exported, **unused** by the element |
| embed JWT issuer | `apps/auth/.../embed/authorize/actions.ts` (`authorizeEmbed`) | 15-min ES256 PlayaOS embed JWT; origin allowlist (PLA-806) |
| embed submission auth | **`authenticateEmbedSubmissionRequest`** (`@playa-os/portal-infra/embed/auth:241`) | validates the **ES256 PlayaOS embed token** (`verifyPlayaOSToken`, `expectedAud=orgId`) + `X-Camp-Key`; returns `{orgId, profileId, error}` (`profileId` may be null for the anonymous path). Used by `embed/waivers.ts`. |
| (wrong helper — do not use) | `authenticateEmbedRequest` (`:32`) | **Supabase-JWT-only** (`looksLikeSupabaseJwt` → else 401); used by `members.ts`; would **reject** the popup ES256 token |
| dues status query | `getDuesStatus(orgId, {userId, year, paymentStatus})` (`packages/db/src/queries/payments.ts:259`) | reads `user_payment_status` view; `desc(year)`; returns `{userId, year, paymentStatus, amountOwed, amountPaid, balance}` (amounts are **nullable strings**) |
| embed route mount | `services/api/src/index.ts` | each embed route is a Hono sub-app registered here |
| SDK API base | `packages/embed-sdk/src/config.ts:5` | `https://api.playaos.app/api/embed/v1/...` |

## Goals / Non-goals

**Goals (augment model, chosen):**
- A new **member-authed embed endpoint** returning the caller's own dues status.
- Wire `<playaos-dues>` to popup-auth and render a paid-status section; when paid, hide the pay widget.
- Keep the anonymous Givebutter payment path unchanged.

**Non-goals:** changing/blocking the anonymous Givebutter payment flow · multi-year selection (default latest year) · the dead Stripe embed path (superseded per ADR-040) · open/click · localStorage token persistence (stays in-memory per PLA-806).

## Architecture / data flow

```
<playaos-dues> (Slice 1: anonymous Givebutter pay widgets)
  + NEW status section: "Sign in to check your dues status" button
click →
  ensureFreshToken(campKey) → openAuthPopup if missing/expiring → ES256 embed JWT (in-memory)
  → GET https://api.playaos.app/api/embed/v1/dues/me   (Authorization: Bearer <jwt>)   [NEW]
       authenticateEmbedSubmissionRequest → {orgId, profileId}
       → getDuesStatus(orgId, {userId: profileId}) → latest-year row
       → { paymentStatus, year, amountOwed, amountPaid, balance }
  → render status in shadow DOM (paid ✓ / partial / owe $X); if paid → hide the pay-widget group
  (popup cancelled / error → keep the button + a small message; anonymous pay widget unaffected)
```

## Component 1 — new endpoint `GET /api/embed/v1/dues/me`

New Hono sub-app `services/api/src/routes/embed/dues.ts` (mirroring `embed/waivers.ts`, **not** `members.ts`), registered in `services/api/src/index.ts`.

- Auth: `const auth = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest)` (validates the ES256 popup token + `X-Camp-Key`). On `auth.error` return `auth.status`. **Require a member:** if `auth.profileId` is null → `401` (dues/me needs an authenticated member, not the anonymous path).
- Query: `const rows = await getDuesStatus(orgId, { userId: profileId })`; take the first row (view is `desc(year)`) as the member's current-year status.
- Response (single object, not paginated), validated with a Zod schema mirroring `DuesStatusSchema` (amounts nullable strings):
  ```
  { paymentStatus, year, amountOwed, amountPaid, balance }   // paymentStatus null when no dues row
  ```
- No API-key scope (this is member-JWT-authed, not the `dues:read` secret path).

## Component 2 — embed-sdk helper `getMyDuesStatus(campKey)`

New module `packages/embed-sdk/src/dues-status.ts`:
```
export interface MyDuesStatus {
  paymentStatus: string | null; year: number | null;
  amountOwed: string | null; amountPaid: string | null; balance: string | null;
}
export async function getMyDuesStatus(campKey: string): Promise<MyDuesStatus> {
  const token = await ensureFreshToken(campKey);          // triggers popup if needed
  const res = await fetch(`${EMBED_API_BASE}/dues/me`, {
    headers: { Authorization: `Bearer ${token}`, "X-Camp-Key": campKey },   // both required by the auth helper
  });
  if (!res.ok) throw new EmbedDuesError(res.status);
  return res.json();
}
```
`EMBED_API_BASE` = `https://api.playaos.app/api/embed/v1` (shared with `config.ts` — extract a small const or reuse). Fetch is injectable/mockable for tests.

## Component 3 — element wiring (`PlayaosDuesElement.render`, `packages/embed-sdk/src/index.ts`)

Vanilla DOM, matching the existing Givebutter-injection style (no React):
- Append a status container + a `<button>` "Sign in to check your dues status" to the shadow DOM (below the widgets).
- Button `click` handler: disable + "Checking…" → `await getMyDuesStatus(campKey)`:
  - `paymentStatus === "paid"` → render "Paid ✓" (success styling); **hide the pay-widget group**.
  - `"partial"` → "You've paid $amountPaid of $amountOwed — $balance remaining" (keep the widget).
  - `"unpaid"` → "You owe $amountOwed" (keep the widget).
  - `null` (no dues row) → "No dues on file for your account" (keep the widget).
  - throw (popup cancelled / 401 / network) → re-enable the button + a small "Couldn't load your status — try again" message; **never** disturb the anonymous widget.

## Auth / security

- The endpoint uses **`authenticateEmbedSubmissionRequest`** (the ES256-validating helper used by `embed/waivers.ts`) — it verifies the popup token via `verifyPlayaOSToken` (`expectedAud=orgId`) and requires `X-Camp-Key`. **Do not** use `authenticateEmbedRequest` (Supabase-JWT-only — it rejects the popup token). Reject a null `profileId` (the anonymous path). Org boundary + profile come entirely from the verified token, never from a param.
- Origin is already allowlisted at the popup (PLA-806). Token stays in-memory (`auth-state.ts`), never persisted.

## Testing

- **API** (`services/api/src/routes/embed/__tests__/dues.test.ts`, mirroring `waivers.test.ts`): mock `authenticateEmbedSubmissionRequest` + `getDuesStatus`; assert (a) returns the caller's own status for `{userId: profileId}`, (b) 401 when auth fails, (c) 401 when `profileId` is null (anonymous), (d) `paymentStatus: null` when no row.
- **embed-sdk** (`dues-status.test.ts`): mock `ensureFreshToken` + `fetch`; assert success parse, error throw on non-ok, and that the token is sent as `Authorization: Bearer`.
- **Element** (if embed-sdk has a jsdom harness — check `packages/embed-sdk` test setup): button renders; click → `getMyDuesStatus` called with `camp-key`; paid → widget hidden; error → button re-enabled. If no element-test harness exists, cover the logic via the helper test + note the element wiring is exercised manually.

## Acceptance criteria

- [ ] `GET /api/embed/v1/dues/me` (auth via `authenticateEmbedSubmissionRequest` + `X-Camp-Key`) returns the popup-authenticated member's own dues status (`{paymentStatus, year, amountOwed, amountPaid, balance}`); 401 on invalid/missing token or null `profileId`; `paymentStatus: null` when no dues row. Registered in `services/api/src/index.ts`. Zod-validated response.
- [ ] `getMyDuesStatus(campKey)` in embed-sdk: `ensureFreshToken` → fetch `/dues/me` with Bearer token → typed result; throws on non-ok.
- [ ] `<playaos-dues>` renders an auth-gated status section (sign-in button → status), hides the pay widget when paid, and leaves the anonymous Givebutter widget unaffected on cancel/error.
- [ ] Tests: API route (own-status / 401 / no-dues), `getMyDuesStatus` (success/error/token), element wiring where a harness exists. `pnpm --filter @playa-os/api run build` + the embed-sdk build clean.
