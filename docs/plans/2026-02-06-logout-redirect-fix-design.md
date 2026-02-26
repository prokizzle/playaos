# Logout Redirect Fix

## Problem

Clicking Sign Out in the member or admin portal intermittently shows a Next.js error overlay instead of redirecting to /login.

## Root Cause

The `signOut()` server action calls `supabase.auth.signOut()` then `redirect("/login")`. Next.js sends the redirect to the client, but the client-side router also revalidates the current page's server components. When the layout re-runs with no session, it calls `redirect("/login")` again. This second redirect during revalidation intermittently throws an unhandled error.

## Solution

Two-part fix:

### 1. Client-Side SignOutButton Component

Replace server action sign-out with a client component that:
- Calls `supabase.auth.signOut()` via browser client
- Redirects with `window.location.href` (hard navigate, no RSC revalidation)
- Accepts `redirectTo` prop (defaults to `/login`, `/apply` for public layout)
- Redirects even if signOut fails (middleware handles stale sessions)
- Shows loading state while sign-out is in progress

### 2. Portal Error Boundary

Add `src/app/(portal)/error.tsx` as safety net:
- Catches render errors in member and admin routes
- Redirects to `/login` for auth-related errors
- Shows user-friendly error page with escape hatch for other errors
- Reports non-auth errors to Sentry

## Files Changed

| File | Change |
|------|--------|
| `src/components/sign-out-button.tsx` | New client component |
| `src/app/(portal)/member/layout.tsx` | Replace server action with SignOutButton |
| `src/app/(portal)/admin/layout.tsx` | Replace server action with SignOutButton |
| `src/app/(public)/layout.tsx` | Replace server action with SignOutButton |
| `src/components/mobile-nav.tsx` | Replace signOutAction prop with signOutSlot (ReactNode) |
| `src/app/(portal)/error.tsx` | New error boundary |
