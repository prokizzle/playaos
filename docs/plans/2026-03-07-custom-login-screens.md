# Custom Login Screens — Platform vs Portal

**Date:** 2026-03-07
**Status:** Approved

## Goal

Replace Clerk's hosted `<SignIn>` component with custom login forms so:
- Auth stays on-domain (no redirect to `clerk.accounts.dev`)
- Platform console and camp portal have differentiated login screens
- Portal login shows camp branding (name now, logo/colors later)
- Cross-subdomain auth works reliably in development and production

## Route Structure

| Route group | Path | Purpose |
|---|---|---|
| `(platform-public)` | `/login/[[...rest]]` | Platform console login |
| `(portal)` | `/login/[[...rest]]` | Camp portal login |

The old `(auth)/login/[[...rest]]` route is deleted.

Middleware already separates domains — `app.*` / `localhost` renders `(platform-public)`, subdomains render `(portal)`. Both covered by existing `isPublicRoute` matcher for `/login(.*)`.

## Shared Hook

`src/hooks/use-email-password-sign-in.ts`

Wraps Clerk's `useSignIn()` hook. Exposes:
- `signInWithEmail(email, password)` — email+password auth
- `signInWithOAuth(provider: "google" | "apple")` — OAuth redirect
- `status` — `"idle" | "loading" | "error"`
- `error` — user-facing error message

Accepts `redirectUrl` prop so each login page controls where to land post-auth.

## Platform Login

`src/app/(platform-public)/login/[[...rest]]/page.tsx`

- `"use client"` component (no org resolution needed)
- "Sign in to Playa OS" heading
- Email + password form
- Google and Apple OAuth buttons (always shown)
- Redirects to `/dashboard` after sign-in
- If already signed in, redirects to `/dashboard` immediately
- Centered card on `bg-base-200`, no sidebar

`src/app/(platform-public)/layout.tsx`

- Bare layout: no sidebar, no auth check
- Just renders `{children}` in a minimal wrapper

## Portal Login

`src/app/(portal)/login/[[...rest]]/page.tsx`

- Server component
- Reads `x-org-host` from `headers()`, extracts slug from subdomain
- Queries org from DB by slug
- If not found: renders "Camp not found" error
- Calls `getAuthSignInSettings()` for OAuth toggle state
- Passes `org.name` and sign-in settings to client form

`src/app/(portal)/login/portal-login-form.tsx`

- `"use client"` component
- Shows camp name as heading (e.g. "Sign in to Demo Camp")
- Email + password form
- Google/Apple OAuth buttons conditional on `AuthSignInSettings`
- Redirects to `/dashboard` after sign-in
- DaisyUI `alert alert-error` for error states

## Portal Post-Login Routing

Single `/dashboard` entry point for portal. The dashboard page renders admin or member view based on profile role. Admins get a toggle (cookie) to switch to member view. No role-based redirect logic in the login flow.

## Sign-In Methods

Both platform and portal support:
- Email + password (always)
- Google OAuth (platform: always; portal: per-camp toggle)
- Apple OAuth (platform: always; portal: per-camp toggle)

Per-camp toggles use the existing `AuthSignInSettings` system in `camp_settings`.

## Middleware Changes

- Remove `signInUrl` / `signUpUrl` from `clerkMiddleware()` options
- No new route matchers needed
- `x-org-host` header already set before public route check

## Branding (future)

Portal login is structured so camp admins can eventually configure:
- Logo
- Background image
- Welcome message
- Theme colors

For now, only camp name is shown. The server component pattern makes adding these fields straightforward.

## Files

### Create
- `src/hooks/use-email-password-sign-in.ts`
- `src/app/(platform-public)/login/[[...rest]]/page.tsx`
- `src/app/(platform-public)/layout.tsx`
- `src/app/(portal)/login/[[...rest]]/page.tsx`
- `src/app/(portal)/login/portal-login-form.tsx`

### Delete
- `src/app/(auth)/login/[[...rest]]/page.tsx`

### Modify
- `src/proxy.ts` — remove `signInUrl`/`signUpUrl` options
