# Routing Separation: Platform vs Portal Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fix wrong post-login redirects and enforce that platform routes only work on `app.*` and portal routes only work on camp subdomains.

**Architecture:** Three targeted fixes: (1) remove the global `/dashboard → /member/dashboard` Next.js redirect that fires on all domains, (2) make the login page context-aware so it sends platform users to `/dashboard` and portal users to `/admin/dashboard`, (3) add route enforcement in `proxy.ts` so each domain 404s on the other's routes. Also delete the dead `src/proxy.ts` file.

**Tech Stack:** Next.js 15 App Router, Clerk (`@clerk/nextjs`), `proxy.ts` as the middleware file (not `middleware.ts` — custom filename).

---

## Background

- **`proxy.ts`** (project root) is the Next.js middleware. It branches on hostname:
  - `app.playaos.app` → platform console
  - `playaos.app` / `www.playaos.app` → marketing
  - anything else → org portal (sets `x-org-host` request header)
- **`(platform)`** routes: `/dashboard`, `/billing`, `/orgs`, `/settings`, `/team`
- **`(portal)`** routes: `/admin/*`, `/member/*`
- **`src/proxy.ts`** — dead code, named export `proxy` (not `default`), never imported. Delete it.

---

## Task 1: Remove global `/dashboard` redirect

**Files:**
- Modify: `next.config.mjs:20-28`

The `redirects()` function sends all `/dashboard` requests to `/member/dashboard` regardless of domain. This causes platform users on `app.playaos.app` to land on a portal route after login.

**Step 1: Remove the redirects function**

Delete lines 20–28 from `next.config.mjs`. The file should go from:

```js
  async redirects() {
    return [
      {
        source: "/dashboard",
        destination: "/member/dashboard",
        permanent: false,
      },
    ];
  },
```

To: nothing (remove the entire `redirects()` block).

**Step 2: Verify build compiles**

```bash
pnpm run build
```

Expected: build succeeds, no redirect-related errors.

**Step 3: Commit**

```bash
git add next.config.mjs
git commit -m "fix: remove global /dashboard → /member/dashboard redirect"
```

---

## Task 2: Context-aware login page

**Files:**
- Modify: `src/app/(auth)/login/[[...rest]]/page.tsx`

The login page currently always uses `fallbackRedirectUrl="/dashboard"`. On a camp subdomain like `wafflecamp.playaos.app`, that sends users to the platform `/dashboard` (which no longer redirects anywhere after Task 1, so it would 404 or show the platform UI).

Fix: read the `host` header in the server component and pick the right fallback:
- `app.playaos.app` (or `localhost` in dev) → `/dashboard` (platform console)
- anything else → `/admin/dashboard` (portal; the admin layout already redirects non-admins to `/member/dashboard`)

**Step 1: Rewrite the login page**

```tsx
import { headers } from "next/headers";

import { SignIn } from "@clerk/nextjs";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

export default async function LoginPage() {
  const hdrs = await headers();
  const host = (hdrs.get("host") ?? "").split(":")[0];

  // Platform console or local dev → platform dashboard
  // Portal subdomain / custom domain → portal admin dashboard
  const isPlatform = host === `app.${BASE_DOMAIN}` || host === "localhost";
  const fallbackRedirectUrl = isPlatform ? "/dashboard" : "/admin/dashboard";

  return (
    <div className="flex min-h-screen items-center justify-center">
      <SignIn
        fallbackRedirectUrl={fallbackRedirectUrl}
        appearance={{
          elements: {
            rootBox: "mx-auto",
            card: "shadow-lg",
          },
        }}
      />
    </div>
  );
}
```

**Step 2: Run lint**

```bash
npx biome check src/app/\(auth\)/login/\[\[...rest\]\]/page.tsx
```

Expected: no errors.

**Step 3: Commit**

```bash
git add src/app/\(auth\)/login/\[\[...rest\]\]/page.tsx
git commit -m "fix: context-aware login redirect — platform vs portal"
```

---

## Task 3: Middleware route enforcement

**Files:**
- Modify: `proxy.ts` (project root)

Add cross-domain route blocking so:
- `app.playaos.app` accessing `/admin/*` or `/member/*` → redirect to `/dashboard`
- Portal subdomain accessing `/dashboard`, `/billing`, `/orgs/*`, `/settings`, `/team` → redirect to `/admin/dashboard`

This prevents accidental cross-domain route access and gives a clear signal when something routes wrongly.

**Step 1: Update proxy.ts**

```ts
import { NextResponse } from "next/server";

import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

// Routes that never need auth — check both portal and platform paths
const isPublicRoute = createRouteMatcher([
  "/",
  "/apply(.*)",
  "/api/webhooks/(.*)",
  "/api/cron/(.*)",
  "/api/booking/(.*)",
  "/api/orgs/slug-check",
  "/terms",
  "/privacy",
  "/unsubscribed",
  "/studio(.*)",
  "/sign-in(.*)",
  "/sign-up(.*)",
]);

// Routes that belong exclusively to each domain
const isPortalRoute = createRouteMatcher(["/admin(.*)", "/member(.*)"]);
const isPlatformRoute = createRouteMatcher([
  "/dashboard(.*)",
  "/billing(.*)",
  "/orgs(.*)",
  "/settings(.*)",
  "/team(.*)",
]);

export default clerkMiddleware(async (auth, request) => {
  const host = request.headers.get("host") ?? "";
  const hostname = host.split(":")[0];

  // --- Platform dashboard (app.) ---
  if (hostname === `app.${BASE_DOMAIN}`) {
    // Portal routes don't belong on the platform domain
    if (isPortalRoute(request)) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    if (!isPublicRoute(request)) await auth.protect();
    return NextResponse.next();
  }

  // --- Marketing site (www. or base domain) ---
  if (hostname === BASE_DOMAIN || hostname === `www.${BASE_DOMAIN}`) {
    return NextResponse.next();
  }

  // --- Org portal (subdomain or custom domain) ---
  // Platform routes don't belong on the portal domain
  if (isPlatformRoute(request)) {
    return NextResponse.redirect(new URL("/admin/dashboard", request.url));
  }

  // Forward x-org-host as a REQUEST header so server components can read it via headers().
  // Must use NextResponse.next({ request: { headers } }) — setting on response headers
  // sends them to the browser only, not to server components.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-org-host", host);

  if (!isPublicRoute(request)) {
    await auth.protect();
  }

  return NextResponse.next({
    request: { headers: requestHeaders },
  });
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
```

**Step 2: Run lint**

```bash
npx biome check proxy.ts
```

Expected: no errors.

**Step 3: Commit**

```bash
git add proxy.ts
git commit -m "fix: enforce platform/portal route separation in middleware"
```

---

## Task 4: Delete dead src/proxy.ts

**Files:**
- Delete: `src/proxy.ts`

`src/proxy.ts` exports `export const proxy = clerkMiddleware(...)` — a named export that Next.js never picks up as middleware. It was superseded by the root `proxy.ts`. It's dead code with diverged logic (role-based redirects that bypass the hostname routing) and will cause confusion.

**Step 1: Delete the file**

```bash
git rm src/proxy.ts
```

**Step 2: Verify no imports**

```bash
grep -r "from.*src/proxy\|require.*src/proxy" src/ --include="*.ts" --include="*.tsx"
```

Expected: no output (nothing imports it).

**Step 3: Commit**

```bash
git commit -m "chore: remove dead src/proxy.ts (superseded by root proxy.ts)"
```

---

## Verification

After all tasks, manually verify:

1. `app.playaos.app/login` → after login → lands on `/dashboard` (platform console)
2. `wafflecamp.playaos.app/login` → after login → lands on `/admin/dashboard` (admin) or `/member/dashboard` (member, via admin layout redirect)
3. `app.playaos.app/admin/dashboard` → redirects to `app.playaos.app/dashboard`
4. `wafflecamp.playaos.app/dashboard` → redirects to `wafflecamp.playaos.app/admin/dashboard`
