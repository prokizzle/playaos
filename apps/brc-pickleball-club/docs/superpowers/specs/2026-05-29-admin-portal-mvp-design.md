# Admin Portal MVP — Design

**Date:** 2026-05-29
**Owner:** Nick Prokesch
**Status:** Draft (awaiting review)
**Linear scope:** BRC-21 (install only — no provider), **BRC-22** (auth — supersedes the issue's stale popup spec with redirect-PKCE + server-side gating), BRC-23 (admin shell), BRC-18 (triage core)
**Out of scope:** member portal (BRC-19/20), interest-form rewire to PlayaOS API (BRC-16), member roster page, dues, shifts.

## Goal

Stand up a gated `/admin` portal in the BRC Next.js app that lets Parker and Ellis triage applications (list, filter, approve / reject / waitlist) against the live PlayaOS BRC org — replacing the current "read Sentry events + Gmail + the SheetDB mirror" workflow.

## Non-goals

- Member-facing routes (`/member/*`) — separate spec.
- Migrating `submitInterest` to `client.applications.create` — separate spec (BRC-16).
- A separate roster page — folded into a later iteration once triage is in flight.
- Dues collection, shifts, payments UI — out.
- A bespoke design system — we consume `@playaos/ui-default`'s `AdminShellLayout`.

## Background

Earlier attempts at BRC-15/22 assumed a popup-based auth flow with `onAuth` callback, `validateSession` helper, and HttpOnly cookie set by the SDK. The shipped PlayaOS SDK is materially different:

- **Auth is full-redirect OAuth2 + PKCE.** `<PlayaOSLogin slug clientId returnTo>` stashes a PKCE verifier + state in `sessionStorage` and `window.location`s to `auth.playaos.app/c/{slug}/login`. The IdP redirects back to `returnTo?code&state`; `usePlayaOSAuth({clientId})` exchanges the code for `{ idToken, refreshToken, expiresAt }` client-side. No popup, no `onAuth`, no built-in cookie, no `validateSession` export.
- **The official setup doc** (https://playaos.app/skills/playaos-sdk-setup.md) explicitly leaves middleware, cookies, JWT verification, refresh, and sign-out to the consumer. It documents `@playaos/sdk` + `@playaos/api-client` for data access and `<PlayaOSProvider>` for client-side hooks, with a hard rule: never ship `PLAYAOS_API_KEY` (`pk_live_*`) to the browser.
- **Applicant data is PII.** Listing applications uses the camp `PLAYAOS_API_KEY` — if we exposed it client-side, anyone could fetch all applicants' names, emails, phones, cities. The admin portal must keep the camp key server-side.

This spec resolves all of that.

## Decisions

| # | Decision | Rationale |
|---|---|---|
| 1 | **Server-side gating** — HttpOnly cookie + `middleware.ts` JWT verify | Real protection for applicant PII; SSR-safe; page shell never renders for unauthed users |
| 2 | **Triage core scope** — list + status filters + approve/reject/waitlist; no separate roster page yet | Smallest thing that actually replaces the manual triage flow |
| 3 | **Live creds end-to-end** — verify against the real BRC org (PLA-485) | Catches integration mistakes; smoke test is the acceptance signal |
| 4 | **Server-side data access** — server-only `PLAYAOS_API_KEY`, RSC + server actions; no client data hooks | Camp read key + idToken never reach the browser; gating is enforced on data, not just page |
| 5 | **No `<PlayaOSProvider>` this round** | Implied by decision 4: client data hooks aren't used. `<PlayaOSLogin>` and `usePlayaOSAuth` read props + `sessionStorage`, not provider context — they work standalone. Sidesteps the publishable-key requirement entirely. |

## Architecture

### Dependencies

```
@playaos/api-client   server-side createClient + typed client (PlayaOSClient)
@playaos/react        <PlayaOSLogin>, usePlayaOSAuth (client, login flow only)
@playaos/ui           peer of ui-default
@playaos/ui-default   AdminShellLayout (Tailwind-styled wrapper)
@tanstack/react-query peer of @playaos/react; satisfies the dep even though no client hooks run
jose                  JWT verification + remote JWKS in middleware/route handlers
```

**Deliberately NOT installed: `@playaos/sdk`.** Despite the official setup doc leading with `pnpm add @playaos/sdk`, that package is the client-side ecosystem layer (`PlayaOSProvider`, `useDuesStatus`/`useRealtime`/`useAppearance`, `CrowdedPaymentWidget`/`GivebutterPaymentWidget`/`DuesStatusBadge`). Decisions 4 + 5 eliminate every reason we'd need it for this round; pulling it in would add client-side surface area and a publishable-key requirement we sidestep entirely.

### File layout (additions)

```
lib/playaos/
  client.ts             server-only createClient (PLAYAOS_API_KEY + PLAYAOS_API_BASE_URL)
  verify.ts             jose JWT verify against cached JWKS at {auth-base}/.well-known/jwks.json
  session.ts            HttpOnly cookie read/write helpers + getSession() (server)
  applications.ts       listApplications({status, year}) → server-only data fn

middleware.ts           matches /admin/:path* — read cookie, verify idToken, check role + orgId

app/sign-in/page.tsx    client; renders <PlayaOSLogin> with returnTo=/auth/callback?next=...
app/auth/callback/page.tsx  client; usePlayaOSAuth → POST to /api/auth/session → router.replace(next)
app/api/auth/session/route.ts  POST set cookie (verifies idToken first); DELETE clear cookie
app/api/auth/refresh/route.ts  uses refreshToken at /api/auth/v1/refresh → mints new idToken → reset cookie

app/admin/layout.tsx                    server; getSession() defense-in-depth + <AdminShellLayout> with BRC palette
app/admin/page.tsx                      server; redirect → /admin/applications
app/admin/applications/page.tsx         server; reads ?status filter; lists applications via listApplications()
app/admin/applications/actions.ts       "use server"; approve/reject/waitlist via client.admin.applications
```

### Env vars

Add to `.env.example` (placeholder values) and document in `CLAUDE.md`'s Env vars section:

| Name | Scope | Purpose |
|---|---|---|
| `PLAYAOS_API_KEY` | **server-only** (no `NEXT_PUBLIC_`) | `pk_live_*` camp read key. Used by `lib/playaos/client.ts` only. |
| `PLAYAOS_API_BASE_URL` | server | Tenant data API base (e.g. `https://brc-pickleball-club.playaos.app`) |
| `PLAYAOS_ORG_ID` | server | UUID of the BRC org; middleware checks `claims.orgId === PLAYAOS_ORG_ID` |
| `NEXT_PUBLIC_PLAYAOS_CLIENT_ID` | public | OAuth client id; passed to `<PlayaOSLogin>` + `usePlayaOSAuth` |
| `NEXT_PUBLIC_PLAYAOS_ORG_SLUG` | public | Org slug for the IdP login URL `auth.playaos.app/c/{slug}/login` |
| `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL` | public | Default `https://auth.playaos.app`; also derives JWKS URL `{base}/.well-known/jwks.json` |

Live values are already stashed in gitignored `.env.local`. `.env.example` gets variable names + placeholders only.

## Auth flow

```
1. Unauthed GET /admin/applications
   → middleware.ts: no cookie / invalid → 307 /sign-in?return_to=/admin/applications

2. /sign-in renders <PlayaOSLogin
                        slug={NEXT_PUBLIC_PLAYAOS_ORG_SLUG}
                        clientId={NEXT_PUBLIC_PLAYAOS_CLIENT_ID}
                        returnTo={`${origin}/auth/callback?next=${encodeURIComponent(return_to)}`}>

3. Click → window.location → auth.playaos.app/c/{slug}/login?return_to=…&client_id=…
   (PKCE verifier + state written to sessionStorage)

4. IdP authenticates the user → 302 back to /auth/callback?code=…&state=…&next=…

5. /auth/callback (client):
   usePlayaOSAuth({ clientId }) reads ?code&state, validates state, runs the
   PKCE exchange against {AUTH_BASE}/api/auth/v1/exchange → { idToken, refreshToken, expiresAt }
   Then POST to /api/auth/session with that payload.

6. POST /api/auth/session (route handler):
   a) Re-verify idToken via jose against cached JWKS ({AUTH_BASE}/.well-known/jwks.json)
   b) Assert claims.role ∈ {"admin", "super_admin"} AND claims.orgId === PLAYAOS_ORG_ID
   c) On pass: set HttpOnly Secure SameSite=Lax cookie holding { idToken, refreshToken, expiresAt }
      (single JSON cookie; values opaque to client JS)
   d) On fail: 401 / 403 with a structured reason

7. callback router.replace(next ?? "/admin")

8. Subsequent /admin/* request:
   middleware reads cookie, verifies idToken, checks expiry.
   - valid + unexpired → next()
   - valid but past expiresAt → 307 /api/auth/refresh?next=<original>
   - missing / invalid → 307 /sign-in?return_to=<original>

9. /api/auth/refresh:
   POST {AUTH_BASE}/api/auth/v1/refresh with the cookie's refreshToken.
   On success → reset session cookie with new tokens, 307 to next.
   On failure → clear cookie, redirect /sign-in.

10. Sign-out: button → DELETE /api/auth/session → clear cookie → redirect /.
```

`app/admin/layout.tsx` calls `getSession()` again before rendering — defense-in-depth. Middleware and layout both check; one buggy middleware match shouldn't expose PII.

## Triage page

`/admin/applications` (Server Component):

- Filter tabs above the table: `All · Pending · Waitlisted · Approved · Rejected` (maps to `ApplicationStatus`). Selected status passed as `?status=…`.
- Table columns: `name`, `playa_name`, `email`, `city`, `burns`, `pickleball_level`, `status`, `submitted_at`, `actions`.
- Row actions: `Approve` · `Waitlist` · `Reject` — `<form action={action}>` server-action buttons. After action: `revalidatePath('/admin/applications')`.
- Empty state when zero rows for the filter; error boundary for fetch failures with a Retry button (a re-fetch via `router.refresh()`).
- Layout uses `<AdminShellLayout>` from `@playaos/ui-default` with BRC palette (court / sunset / cream / dust) applied via Tailwind class overrides.
- Loading: `<Suspense>` boundary around the table; the rest of the shell stays interactive.

## Data flow

**Read (server):**

```ts
// lib/playaos/client.ts (server-only)
import { createClient } from "@playaos/api-client";
export const playaos = createClient({
  apiKey: process.env.PLAYAOS_API_KEY!,
  baseUrl: process.env.PLAYAOS_API_BASE_URL!,
});

// lib/playaos/applications.ts
import { playaos } from "./client";
export async function listApplications(opts: { status?: string }) {
  return playaos.applications.list(opts);  // GET {base}/applications?status=…
}

// app/admin/applications/page.tsx (RSC)
const apps = await listApplications({ status: searchParams.status });
```

**Write (server action):**

```ts
// app/admin/applications/actions.ts
"use server";
import { getSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";
import { revalidatePath } from "next/cache";

async function transition(id: string, status: "approved" | "rejected" | "waitlisted") {
  const session = await getSession();
  if (!session) throw new Error("Unauthorized");
  // SDK signature: transition(id, payload, { accessToken })
  await playaos.admin.applications.transition(
    id,
    { status },
    { accessToken: session.idToken },
  );
  revalidatePath("/admin/applications");
}

export const approveApplication  = (id: string) => transition(id, "approved");
export const rejectApplication   = (id: string) => transition(id, "rejected");
export const waitlistApplication = (id: string) => transition(id, "waitlisted");
```

The server action reads the HttpOnly cookie via `next/headers`, so the idToken never reaches the client.

## Error handling

| Failure | Behavior |
|---|---|
| No cookie / invalid JWT | `middleware` → 307 `/sign-in?return_to=…` |
| Token expired, refresh succeeds | `/api/auth/refresh` swaps tokens transparently |
| Token expired, refresh fails | Clear cookie, redirect `/sign-in` |
| Wrong org / non-admin role | 403 page with "Not authorized for BRC admin" + sign-out link |
| Exchange failure (bad code/state at callback) | Error UI on callback page + "Try again" link to `/sign-in` |
| `applications.list` error | Error boundary inside `/admin/applications` with retry button (`router.refresh()`); errors captured to Sentry tagged `kind:"playaos", op:"list-applications"` |
| `admin.applications.transition` error | Inline status under the row + form re-enabled; no optimistic false-success; tagged `kind:"playaos", op:"transition-application"` |
| JWKS fetch failure in middleware | Fail closed → redirect `/sign-in` with a `kind:"playaos", op:"jwks-fetch"` Sentry breadcrumb |

## Security

- `PLAYAOS_API_KEY` is server-only; never imported into a client component. Verified at build time: `lib/playaos/client.ts` does not have `"use client"` and is not imported by any client file.
- Session cookie: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, no client-readable storage of `idToken`/`refreshToken`. Cookie expires shortly after `refreshToken` lifetime.
- JWKS cached in-memory per server instance with a TTL (e.g. 10 min) — refetched on `kid` miss or TTL expiry. `jose`'s `createRemoteJWKSet` handles this.
- CSRF: server actions are POST + Next 16 handles the action-id CSRF surface. Session POST + sign-out DELETE also same-origin.
- Sign-in callback validates PKCE state against `sessionStorage` (SDK does this); on mismatch, no exchange runs.

## Verification

**Static / build:**
- `npx tsc --noEmit` clean
- `pnpm lint` clean
- `pnpm build` clean (catches server-action module-shape issues the dev server hides)

**Unit:**
- `lib/playaos/verify.ts`: valid token, expired token, wrong-org claim, missing claim, JWKS fetch failure → expected outcomes.
- `lib/playaos/session.ts`: cookie set/read roundtrip, getSession on missing/expired cookies.

**Live smoke (creds in hand from PLA-485):**
- Unauthed `GET /admin/applications` → redirects `/sign-in?return_to=…`
- Sign in as the BRC admin contact via `<PlayaOSLogin>` → IdP flow → lands on `/admin/applications`
- Real applications render with current statuses
- Approve one application → status flips to `approved` on the row + persists on reload
- Reject + Waitlist similarly
- Sign out → cookie cleared → `/admin` redirects to sign-in again
- Wrong-role token (test by forcing a non-admin user if available) → 403 page

**Visual (Playwright):**
- `/sign-in` snapshot
- `/admin/applications` gated table snapshot (signed in, with seeded fixtures)

## Linear updates after merge

- BRC-22: close with a comment referencing this spec — the popup-flow language is obsolete.
- BRC-21: mark complete (install + env) — note `<PlayaOSProvider>` deferred to whichever future spec actually needs client data hooks.
- BRC-23: mark the `/admin` shell delivered; `/member` shell deferred to its own spec.
- BRC-18: mark triage core delivered; roster + detail drawer captured as follow-ups.

## Confirmed (during brainstorming, against `playa-os@main`)

- `createClient` is exported from `@playaos/api-client` (`packages/api-client/src/index.ts` re-exports `createClient`, `PlayaOSClient` from `./client.js`).
- `client.admin.applications.transition(id, payload, { accessToken })` exists with payload type `ApplicationTransitionPayload` (PLA-489).
- IdP exposes `/.well-known/jwks.json` at `auth.playaos.app` (`apps/auth/src/app/.well-known/jwks.json/route.ts`).
- Exchange returns `{ idToken, expiresAt, refreshToken }` (`packages/api-client/src/exchange.ts`).
- idToken claims include `role` and `orgId` (`apps/auth/src/app/api/auth/v1/userinfo/route.ts`).

## Assumptions to verify during implementation

1. `ApplicationTransitionPayload` accepts a `status` field equal to one of `"approved" | "rejected" | "waitlisted"`. The payload type is exported from `@playaos/api-client` — pin the exact shape before wiring the action.
2. The PlayaOS idToken (issued via the IdP exchange in step 5 of the auth flow) is the JWT the admin embed endpoint accepts as `accessToken`. The api-client comment on the `admin` block reads *"Supabase JWT for a camp admin/super_admin"* — PLA-490's Clerk-MITM design intends the idToken to be that JWT, but if the embed API rejects it, the implementation pauses and coordinates with the PlayaOS team rather than guessing a workaround.
3. PLA-485 has issued the BRC org and the admin contact's account exists at IdP — required for the live smoke test. If not, the implementation can land green up to the live verify step and the verify step is deferred.

If any of these turns out wrong during implementation, the plan returns to brainstorming for that piece before proceeding.

## Follow-ups (not this spec)

- BRC-19/20: member portal (profile, dues, waivers) — separate spec.
- BRC-16: rewire `submitInterest` to `client.applications.create` — separate spec; coordinate with retiring the SheetDB pipe.
- Roster page (`/admin/roster`) — fast-follow once triage is in flight.
- Applicant detail drawer with full submission body + notes — fast-follow.
- `<PlayaOSProvider>` mount + client hooks — when a member-portal screen actually needs them.
