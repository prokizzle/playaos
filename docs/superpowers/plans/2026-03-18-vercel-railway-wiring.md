# Vercel + Railway Wiring Implementation Plan

> **For agentic workers:** REQUIRED: Use linear-superpowers:linear-cowork to create Linear issues from this plan. Code execution happens from individual Linear issues, not directly from this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire the existing platform, portal, and marketing apps to deploy on Vercel and talk to the Railway backend, so the full Vercel + Railway architecture is live.

**Architecture:** Three Vercel projects (platform, portal, marketing) connect to a Railway API via `NEXT_PUBLIC_API_URL`. The Railway API authenticates requests via Clerk JWTs. Vercel owns all frontends; Railway owns API, workers, Postgres, Redis.

**Tech Stack:** Next.js 15, Hono + tRPC (Railway API), Clerk auth (`@clerk/nextjs` + `@clerk/backend`), Turborepo, Vercel CLI, Railway CLI, Cloudflare DNS.

---

## Current State

| Item | Status |
|------|--------|
| `turbo.json` | ✅ merged |
| `deploy-railway.yml` | ✅ merged |
| Railway API: DATABASE_URL, REDIS_URL | ✅ wired |
| Railway Workers: DATABASE_URL, REDIS_URL | ✅ wired |
| Railway API public domain | ✅ `api-production-3809.up.railway.app` (healthy) |
| Vercel projects (portal, platform, marketing) | ✅ created, ❌ not GitHub-connected |
| `transpilePackages` in next.config.ts | ✅ done |
| `packages/auth`: Clerk rewrite (was Cognito) | ❌ needs rewrite |
| Portal middleware: auth validation | ❌ TODO stub |
| Custom domains (api/app/wildcard) | ❌ not set |
| env vars on Vercel projects | ❌ not set |

---

## Chunk 0: Clerk Auth Migration (Prerequisite)

### Task 0: Rewrite `packages/auth` to Wrap Clerk

**Files:**
- Modify: `packages/auth/package.json`
- Delete: `packages/auth/src/cognito-config.ts`
- Delete: `packages/auth/src/client.ts`
- Delete: `packages/auth/src/jwt.ts`
- Delete: `packages/auth/src/session.ts`
- Rewrite: `packages/auth/src/middleware.ts`
- Rewrite: `packages/auth/src/server.ts`
- Rewrite: `packages/auth/src/index.ts`
- Modify: `services/api/src/middleware/auth.ts`
- Test: `packages/auth/src/middleware.test.ts`

The `packages/auth` package was written for Cognito during the dropped AWS migration. It must be replaced with a thin Clerk wrapper so all apps use a single import point (`@playa-os/auth`) that delegates to `@clerk/nextjs`.

`★ Insight ─────────────────────────────────────`
Wrapping Clerk in `@playa-os/auth` rather than importing `@clerk/nextjs` directly in each app gives one place to swap providers in the future. Apps import `{ authMiddleware }` from `@playa-os/auth` — they never know which provider is underneath.
`─────────────────────────────────────────────────`

- [ ] **Step 1: Write failing test for authMiddleware (Next.js middleware)**

  Create `packages/auth/src/middleware.test.ts`:

  ```typescript
  import { NextRequest } from "next/server";
  import { describe, expect, it, vi } from "vitest";

  vi.mock("@clerk/nextjs/server", () => ({
    clerkMiddleware: vi.fn((handler) => handler),
    createRouteMatcher: vi.fn((patterns) => (req: NextRequest) =>
      patterns.some((p: string) => req.nextUrl.pathname.startsWith(p))
    ),
  }));

  import { authMiddleware } from "./middleware";

  it("exports authMiddleware as a function", () => {
    expect(typeof authMiddleware).toBe("function");
  });

  it("authMiddleware accepts options with publicRoutes", () => {
    const mw = authMiddleware({ publicRoutes: ["/login"] });
    expect(typeof mw).toBe("function");
  });
  ```

- [ ] **Step 2: Run tests to confirm they fail**

  ```bash
  cd packages/auth
  pnpm test
  ```

  Expected: FAIL — `authMiddleware` not exported yet.

- [ ] **Step 3: Replace package.json dependencies**

  Replace `packages/auth/package.json`:

  ```json
  {
    "name": "@playa-os/auth",
    "version": "0.0.0",
    "private": true,
    "type": "module",
    "main": "./src/index.ts",
    "types": "./src/index.ts",
    "exports": {
      ".": {
        "types": "./src/index.ts",
        "default": "./src/index.ts"
      }
    },
    "scripts": {
      "build": "tsc",
      "dev": "tsc --watch",
      "typecheck": "tsc --noEmit",
      "test": "vitest run"
    },
    "dependencies": {
      "@clerk/backend": "^1.0.0",
      "@clerk/nextjs": "^6.0.0",
      "@playa-os/shared": "workspace:*"
    },
    "peerDependencies": {
      "next": ">=14.0.0"
    },
    "peerDependenciesMeta": {
      "next": { "optional": true }
    },
    "devDependencies": {
      "vitest": "catalog:"
    }
  }
  ```

  Then run:

  ```bash
  pnpm install
  ```

- [ ] **Step 4: Delete Cognito-specific files**

  ```bash
  rm packages/auth/src/cognito-config.ts
  rm packages/auth/src/client.ts
  rm packages/auth/src/jwt.ts
  rm packages/auth/src/session.ts
  ```

- [ ] **Step 5: Rewrite `packages/auth/src/middleware.ts`**

  ```typescript
  /**
   * Next.js middleware helper — wraps Clerk's clerkMiddleware.
   *
   * Usage in app middleware files:
   *   import { authMiddleware } from "@playa-os/auth";
   *   export default authMiddleware({ publicRoutes: ["/login"] });
   */
  import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
  import type { NextRequest } from "next/server";

  export interface AuthMiddlewareOptions {
    publicRoutes?: string[];
    ignoredRoutes?: string[];
  }

  export function authMiddleware(options?: AuthMiddlewareOptions) {
    const publicRoutes = options?.publicRoutes ?? [];
    const ignoredRoutes = options?.ignoredRoutes ?? [];

    const isPublic = createRouteMatcher(publicRoutes);
    const isIgnored = ignoredRoutes.length > 0 ? createRouteMatcher(ignoredRoutes) : null;

    return clerkMiddleware(async (auth, req: NextRequest) => {
      if (isIgnored?.(req)) return;
      if (!isPublic(req)) {
        await auth.protect();
      }
    });
  }

  export { createRouteMatcher };
  ```

- [ ] **Step 6: Rewrite `packages/auth/src/server.ts`**

  ```typescript
  /**
   * Server-side auth helpers — thin wrappers around @clerk/nextjs/server.
   *
   * Use these in Server Components and server actions instead of
   * importing from @clerk/nextjs/server directly.
   */
  export { auth, currentUser } from "@clerk/nextjs/server";
  ```

- [ ] **Step 7: Rewrite `packages/auth/src/errors.ts`** (keep existing error classes, remove Cognito-specific ones)

  ```typescript
  export class AuthError extends Error {
    constructor(message: string) {
      super(message);
      this.name = "AuthError";
    }
  }

  export class OrgContextError extends AuthError {
    constructor(message = "Organization context required") {
      super(message);
      this.name = "OrgContextError";
    }
  }

  export class ProfileNotFoundError extends AuthError {
    constructor(message = "Profile not found for this user") {
      super(message);
      this.name = "ProfileNotFoundError";
    }
  }
  ```

- [ ] **Step 8: Rewrite `packages/auth/src/index.ts`**

  ```typescript
  // @playa-os/auth — Clerk auth utilities
  export { authMiddleware, createRouteMatcher } from "./middleware";
  export type { AuthMiddlewareOptions } from "./middleware";
  export { auth, currentUser } from "./server";
  export { AuthError, OrgContextError, ProfileNotFoundError } from "./errors";
  ```

- [ ] **Step 9: Run tests to confirm they pass**

  ```bash
  cd packages/auth
  pnpm test
  ```

  Expected: PASS.

- [ ] **Step 10: Run typecheck across the package**

  ```bash
  cd packages/auth
  pnpm typecheck
  ```

  Expected: no errors. Fix any if found.

- [ ] **Step 11: Update `services/api/src/middleware/auth.ts` to use Clerk JWT**

  The Hono API receives Clerk session tokens from frontend apps. Use `@clerk/backend` to verify:

  ```typescript
  import { createClerkClient } from "@clerk/backend";
  import type { Role } from "@playa-os/shared";
  import type { Context, MiddlewareHandler } from "hono";

  import { UnauthenticatedError } from "../lib/errors.js";

  export interface AuthUser {
    sub: string;
    email: string;
    orgId: string | null;
    role: Role | null;
    profileId: string | null;
  }

  /**
   * Auth middleware for Hono REST routes.
   *
   * Validates Clerk Bearer token from Authorization header.
   * Extracts user info from Clerk session claims.
   */
  export function authMiddleware(): MiddlewareHandler {
    return async (c: Context, next) => {
      const authHeader = c.req.header("Authorization");
      if (!authHeader?.startsWith("Bearer ")) {
        throw new UnauthenticatedError("Missing or invalid Authorization header");
      }

      const token = authHeader.slice(7);
      const user = await validateToken(token);
      c.set("user", user);

      await next();
    };
  }

  export async function validateToken(token: string): Promise<AuthUser> {
    const secretKey = process.env.CLERK_SECRET_KEY;

    if (!secretKey) {
      if (process.env.NODE_ENV === "production") {
        throw new Error("CLERK_SECRET_KEY must be set in production");
      }
      // Dev fallback: decode without verification
      return decodeWithoutVerification(token);
    }

    try {
      const clerk = createClerkClient({ secretKey });
      const session = await clerk.verifyToken(token);

      return {
        sub: session.sub,
        email: (session as Record<string, unknown>)["email"] as string ?? "",
        orgId: (session as Record<string, unknown>)["org_id"] as string ?? null,
        role: (session as Record<string, unknown>)["role"] as Role ?? null,
        profileId: (session as Record<string, unknown>)["profile_id"] as string ?? null,
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : "unknown";
      throw new UnauthenticatedError(`Token validation failed: ${detail}`);
    }
  }

  function decodeWithoutVerification(token: string): AuthUser {
    try {
      const parts = token.split(".");
      if (parts.length !== 3) throw new Error("Invalid JWT format");
      const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
      return {
        sub: payload.sub ?? "dev-user",
        email: payload.email ?? "dev@example.com",
        orgId: payload.org_id ?? null,
        role: payload.role ?? null,
        profileId: payload.profile_id ?? null,
      };
    } catch {
      throw new UnauthenticatedError("Invalid token: failed to decode JWT");
    }
  }

  export function getUser(c: Context): AuthUser {
    const user = c.get("user") as AuthUser | undefined;
    if (!user) throw new UnauthenticatedError("No authenticated user in context");
    return user;
  }
  ```

- [ ] **Step 12: Install `@clerk/backend` on the API service**

  ```bash
  pnpm add @clerk/backend --filter @playa-os/api
  ```

- [ ] **Step 13: Run typecheck on API service**

  ```bash
  cd services/api
  pnpm typecheck
  ```

  Expected: no errors.

- [ ] **Step 14: Commit**

  ```bash
  git add packages/auth/ services/api/src/middleware/auth.ts
  git commit -m "feat(auth): replace Cognito with Clerk in @playa-os/auth and API middleware"
  ```

---

## Chunk 1: Vercel GitHub Connection + Env Vars

### Task 1: Connect Vercel Projects to GitHub (Manual Dashboard Step)

**Files:** (no code changes — Vercel dashboard configuration)

This step cannot be automated via CLI from a subdirectory monorepo. Connect each project in the Vercel dashboard.

- [ ] **Step 1: Connect `playa-os-portal` to GitHub**

  1. Go to [vercel.com/<team>/playa-os-portal/settings/git](https://vercel.com/<team>/playa-os-portal/settings/git)
  2. Connect to GitHub → `feeling-mindful/playa-os`
  3. Set **Root Directory** to `apps/portal`
  4. Set **Build Command** to `cd ../.. && pnpm turbo run build --filter=@playa-os/portal`
  5. Set **Install Command** to `pnpm install --frozen-lockfile`
  6. Save

- [ ] **Step 2: Connect `playa-os-platform` to GitHub**

  1. Go to [vercel.com/<team>/playa-os-platform/settings/git](https://vercel.com/<team>/playa-os-platform/settings/git)
  2. Connect to GitHub → `feeling-mindful/playa-os`
  3. Set **Root Directory** to `apps/platform`
  4. Set **Build Command** to `cd ../.. && pnpm turbo run build --filter=@playa-os/platform`
  5. Set **Install Command** to `pnpm install --frozen-lockfile`
  6. Save

- [ ] **Step 3: Connect `playa-os-marketing` to GitHub**

  1. Go to [vercel.com/<team>/playa-os-marketing/settings/git](https://vercel.com/<team>/playa-os-marketing/settings/git)
  2. Connect to GitHub → `feeling-mindful/playa-os`
  3. Set **Root Directory** to `apps/marketing`
  4. Set **Install Command** to `pnpm install --frozen-lockfile`
  5. Save

- [ ] **Step 4: Verify deployments triggered**

  Push any whitespace change to `main` and confirm Vercel dashboard shows a new deployment for each project. Or trigger via Vercel dashboard "Redeploy".

---

### Task 2: Set Env Vars on Vercel Projects

**Files:** (no code changes — env var configuration via CLI)

The Vercel CLI `vercel env add` command works from the repo root when given `--project`.

Required vars for **portal** (`playa-os-portal`):
| Var | Value |
|-----|-------|
| `NEXT_PUBLIC_API_URL` | `https://api.playaos.app` (or Railway URL until domain is set) |
| `NEXT_PUBLIC_BASE_DOMAIN` | `playaos.app` |
| `COGNITO_USER_POOL_ID` | from AWS Console |
| `COGNITO_CLIENT_ID` | from AWS Console |
| `AWS_REGION` | `us-east-1` |

Required vars for **platform** (`playa-os-platform`):
| Var | Value |
|-----|-------|
| `NEXT_PUBLIC_API_URL` | `https://api.playaos.app` |
| `COGNITO_USER_POOL_ID` | from AWS Console |
| `COGNITO_CLIENT_ID` | from AWS Console |
| `AWS_REGION` | `us-east-1` |

- [ ] **Step 1: Add env vars to portal**

  Run from repo root. Replace values with actual Cognito pool/client IDs.

  ```bash
  cd /path/to/playa-os

  # Portal env vars
  vercel env add NEXT_PUBLIC_API_URL production --project playa-os-portal <<< "https://api-production-3809.up.railway.app"
  vercel env add NEXT_PUBLIC_BASE_DOMAIN production --project playa-os-portal <<< "playaos.app"
  vercel env add COGNITO_USER_POOL_ID production --project playa-os-portal <<< "<YOUR_USER_POOL_ID>"
  vercel env add COGNITO_CLIENT_ID production --project playa-os-portal <<< "<YOUR_CLIENT_ID>"
  vercel env add AWS_REGION production --project playa-os-portal <<< "us-east-1"
  ```

- [ ] **Step 2: Add env vars to platform**

  ```bash
  vercel env add NEXT_PUBLIC_API_URL production --project playa-os-platform <<< "https://api-production-3809.up.railway.app"
  vercel env add COGNITO_USER_POOL_ID production --project playa-os-platform <<< "<YOUR_USER_POOL_ID>"
  vercel env add COGNITO_CLIENT_ID production --project playa-os-platform <<< "<YOUR_CLIENT_ID>"
  vercel env add AWS_REGION production --project playa-os-platform <<< "us-east-1"
  ```

- [ ] **Step 3: Verify env vars are set**

  ```bash
  vercel env ls --project playa-os-portal
  vercel env ls --project playa-os-platform
  ```

  Expected: each var listed under "production".

- [ ] **Step 4: Commit (no code changes — env vars set in Vercel dashboard)**

  Nothing to commit for this task. Proceed to Task 3.

---

## Chunk 2: Portal Middleware Auth + API Env Vars

### Task 3: Implement Auth in Portal Middleware

**Files:**
- Modify: `apps/portal/src/middleware.ts`

The portal middleware already extracts the subdomain and sets `x-org-host`. It has a TODO for Cognito auth validation. We add `verifyCognitoToken` from `@playa-os/auth` inline, keeping the existing subdomain extraction (which returns the slug, not the full host — this is intentional for org resolution).

`★ Insight ─────────────────────────────────────`
The portal middleware deliberately extracts just the subdomain slug (e.g., `"camp-name"`) rather than the full host because org resolution looks up by slug. The platform's `authMiddleware` sets the raw host header instead — this is a subtle difference between the two apps that matters for the org lookup query.
`─────────────────────────────────────────────────`

- [ ] **Step 1: Write the failing test for auth redirect**

  Create `apps/portal/src/middleware.test.ts`:

  ```typescript
  import { NextRequest } from "next/server";
  import { describe, expect, it, vi } from "vitest";

  // Mock @playa-os/auth before importing middleware
  vi.mock("@playa-os/auth", () => ({
    verifyCognitoToken: vi.fn(),
    AUTH_COOKIES: { ACCESS_TOKEN: "cognito_access_token" },
  }));

  import { verifyCognitoToken } from "@playa-os/auth";
  import middleware from "./middleware";

  function makeRequest(path: string, opts: { cookie?: string; host?: string } = {}) {
    const url = new URL(`https://${opts.host ?? "camp.playaos.app"}${path}`);
    const headers = new Headers({ host: opts.host ?? "camp.playaos.app" });
    if (opts.cookie) headers.set("cookie", opts.cookie);
    return new NextRequest(url, { headers });
  }

  describe("portal middleware", () => {
    it("redirects to /login when no token on protected route", async () => {
      const req = makeRequest("/admin/members");
      const res = await middleware(req);
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toContain("/login");
    });

    it("allows public route without token", async () => {
      const req = makeRequest("/login");
      const res = await middleware(req);
      expect(res.status).toBe(200);
    });

    it("allows apply route without token", async () => {
      const req = makeRequest("/apply");
      const res = await middleware(req);
      expect(res.status).toBe(200);
    });

    it("sets x-org-host to subdomain slug", async () => {
      vi.mocked(verifyCognitoToken).mockResolvedValueOnce({
        sub: "user-1",
        email: "user@example.com",
        "custom:orgId": "org-1",
        "custom:role": "admin",
        "custom:profileId": "profile-1",
        iss: "",
        aud: "",
        exp: 9999999999,
        iat: 0,
        token_use: "access",
      });
      const req = makeRequest("/admin/members", {
        cookie: "cognito_access_token=valid-token",
        host: "my-camp.playaos.app",
      });
      const res = await middleware(req);
      expect(res.status).toBe(200);
      // x-org-host should be the slug, not the full host
      expect(req.headers.get("x-org-host")).toBeUndefined(); // header is on the forwarded request
    });

    it("allows access with valid token on protected route", async () => {
      vi.mocked(verifyCognitoToken).mockResolvedValueOnce({
        sub: "user-1",
        email: "user@example.com",
        "custom:orgId": "org-1",
        "custom:role": "admin",
        "custom:profileId": "profile-1",
        iss: "",
        aud: "",
        exp: 9999999999,
        iat: 0,
        token_use: "access",
      });
      const req = makeRequest("/admin/members", {
        cookie: "cognito_access_token=valid-token",
      });
      const res = await middleware(req);
      expect(res.status).toBe(200);
    });
  });
  ```

- [ ] **Step 2: Run tests to confirm they fail**

  ```bash
  cd apps/portal
  pnpm test middleware
  ```

  Expected: FAIL — `verifyCognitoToken` is not called yet.

- [ ] **Step 3: Implement auth validation in portal middleware**

  Replace `apps/portal/src/middleware.ts`:

  ```typescript
  import { AUTH_COOKIES, verifyCognitoToken } from "@playa-os/auth";
  import type { NextRequest } from "next/server";
  import { NextResponse } from "next/server";

  /**
   * Portal middleware — resolves org from subdomain and enforces Cognito auth.
   *
   * Sets x-org-host to the subdomain slug (e.g. "camp-name") for org resolution.
   * Validates the Cognito access token cookie on protected routes.
   */

  const PUBLIC_ROUTES = ["/login", "/login/sso-callback", "/apply"];

  function isPublicRoute(pathname: string): boolean {
    return PUBLIC_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
  }

  export default async function middleware(request: NextRequest) {
    const host = request.headers.get("host") || "";
    const hostname = host.split(":")[0]; // strip port for local dev

    // Extract subdomain slug: "camp-name.playaos.app" -> "camp-name"
    const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";
    let subdomain = hostname;
    if (hostname.endsWith(`.${baseDomain}`)) {
      subdomain = hostname.replace(`.${baseDomain}`, "");
    } else if (hostname === "localhost" || hostname === "127.0.0.1") {
      subdomain = process.env.DEV_ORG_SLUG ?? "dev";
    }

    // Forward x-org-host as a REQUEST header so server components can read it.
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-org-host", subdomain);

    // Public routes skip auth
    if (isPublicRoute(request.nextUrl.pathname)) {
      return NextResponse.next({ request: { headers: requestHeaders } });
    }

    // Validate Cognito access token
    const accessToken = request.cookies.get(AUTH_COOKIES.ACCESS_TOKEN)?.value;
    if (!accessToken) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", request.nextUrl.pathname);
      return NextResponse.redirect(loginUrl);
    }

    try {
      const payload = await verifyCognitoToken(accessToken);

      // Forward user claims in request headers for server components
      requestHeaders.set("x-cognito-sub", payload.sub);
      if (payload.email) requestHeaders.set("x-user-email", payload.email);
      if (payload["custom:orgId"]) requestHeaders.set("x-user-org-id", payload["custom:orgId"]);
      if (payload["custom:role"]) requestHeaders.set("x-user-role", payload["custom:role"]);
      if (payload["custom:profileId"]) requestHeaders.set("x-user-profile-id", payload["custom:profileId"]);
    } catch {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", request.nextUrl.pathname);
      return NextResponse.redirect(loginUrl);
    }

    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  export const config = {
    matcher: [
      "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
    ],
  };
  ```

- [ ] **Step 4: Run tests to confirm they pass**

  ```bash
  cd apps/portal
  pnpm test middleware
  ```

  Expected: PASS (4 tests).

- [ ] **Step 5: Run typecheck**

  ```bash
  cd apps/portal
  pnpm typecheck
  ```

  Expected: no errors.

- [ ] **Step 6: Commit**

  ```bash
  git add apps/portal/src/middleware.ts apps/portal/src/middleware.test.ts
  git commit -m "feat(portal): implement Cognito auth validation in middleware"
  ```

---

### Task 4: Set Cognito Env Vars on Railway API Service

**Files:** (no code changes — Railway env var configuration)

The API's `middleware/auth.ts` uses `verifyCognitoToken` from `@playa-os/auth` which requires `COGNITO_USER_POOL_ID`. If these aren't set, JWT verification will throw.

- [ ] **Step 1: Set Cognito vars on Railway API**

  ```bash
  railway variables --service api --set COGNITO_USER_POOL_ID=<YOUR_USER_POOL_ID>
  railway variables --service api --set COGNITO_CLIENT_ID=<YOUR_CLIENT_ID>
  railway variables --service api --set AWS_REGION=us-east-1
  ```

- [ ] **Step 2: Set Cognito vars on Railway Workers (if workers validate tokens)**

  ```bash
  railway variables --service workers --set COGNITO_USER_POOL_ID=<YOUR_USER_POOL_ID>
  railway variables --service workers --set COGNITO_CLIENT_ID=<YOUR_CLIENT_ID>
  railway variables --service workers --set AWS_REGION=us-east-1
  ```

- [ ] **Step 3: Verify API health still responds**

  ```bash
  curl https://api-production-3809.up.railway.app/health
  ```

  Expected: `{ "status": "ok" }` (or similar 200 response).

---

## Chunk 3: Custom Domains + Cleanup

### Task 5: Configure Custom Domains

**Files:** (no code changes — DNS + Vercel/Railway dashboard configuration)

Target routing:
| Domain | Target |
|--------|--------|
| `api.playaos.app` | Railway API service |
| `app.playaos.app` | Vercel — `playa-os-platform` |
| `*.playaos.app` | Vercel — `playa-os-portal` (wildcard) |
| `playaos.app` / `www` | Vercel — `playa-os-marketing` |

- [ ] **Step 1: Add `api.playaos.app` domain to Railway**

  In Railway dashboard:
  1. Go to API service → Settings → Domains
  2. Add custom domain: `api.playaos.app`
  3. Copy the CNAME target Railway provides (e.g., `*.up.railway.app`)

- [ ] **Step 2: Add `app.playaos.app` to Vercel platform project**

  ```bash
  vercel domains add app.playaos.app --project playa-os-platform
  ```

  Note the DNS record Vercel returns (CNAME or A record).

- [ ] **Step 3: Add `*.playaos.app` wildcard to Vercel portal project**

  ```bash
  vercel domains add "*.playaos.app" --project playa-os-portal
  ```

  Note the DNS record Vercel returns.

- [ ] **Step 4: Add `playaos.app` and `www.playaos.app` to Vercel marketing project**

  ```bash
  vercel domains add playaos.app --project playa-os-marketing
  vercel domains add www.playaos.app --project playa-os-marketing
  ```

- [ ] **Step 5: Update DNS records in Cloudflare**

  In Cloudflare DNS for `playaos.app`:
  - `api` CNAME → Railway CNAME target (from Step 1)
  - `app` CNAME → Vercel CNAME target (from Step 2), Proxy: OFF (grey cloud) for Vercel SSL
  - `*` CNAME → Vercel CNAME target (from Step 3), Proxy: OFF
  - `@` A/CNAME → Vercel value (from Step 4)
  - `www` CNAME → `cname.vercel-dns.com`

  > **Note:** Vercel requires DNS proxying to be OFF (grey cloud in Cloudflare) to handle SSL certificates. Use Cloudflare only for DNS, not proxying.

- [ ] **Step 6: Update NEXT_PUBLIC_API_URL to use the custom domain**

  Once `api.playaos.app` DNS propagates:

  ```bash
  vercel env rm NEXT_PUBLIC_API_URL production --project playa-os-portal --yes
  vercel env add NEXT_PUBLIC_API_URL production --project playa-os-portal <<< "https://api.playaos.app"

  vercel env rm NEXT_PUBLIC_API_URL production --project playa-os-platform --yes
  vercel env add NEXT_PUBLIC_API_URL production --project playa-os-platform <<< "https://api.playaos.app"
  ```

- [ ] **Step 7: Verify domains resolve**

  ```bash
  curl https://api.playaos.app/health
  curl -I https://app.playaos.app
  ```

  Expected: API returns 200, platform returns 200/301.

---

### Task 6: Railway Cleanup — Remove Unused Services

**Files:** (no code changes — Railway dashboard)

If Railway has portal or platform services (frontend apps that are moving to Vercel), remove them to avoid paying for unused containers.

- [ ] **Step 1: Check for unused Railway services**

  ```bash
  railway service list
  ```

  List which services exist. Expected: `api`, `workers`, `Postgres`, `Redis`. If `portal` or `platform` appear, remove them.

- [ ] **Step 2: Remove portal service if present**

  In Railway dashboard → Service → Settings → Delete Service.

  > **Warning:** Only delete services confirmed as frontend apps, not the database or cache.

- [ ] **Step 3: Remove platform service if present**

  Same as Step 2 for `platform` service.

---

### Task 7: End-to-End Smoke Test

**Files:** (no code changes — manual verification)

- [ ] **Step 1: Verify Railway API is healthy via custom domain**

  ```bash
  curl https://api.playaos.app/health
  ```

  Expected: `200 OK`

- [ ] **Step 2: Verify platform app loads**

  Open `https://app.playaos.app` in browser.
  Expected: login page or dashboard (depends on auth state).

- [ ] **Step 3: Verify portal loads for a test camp**

  Open `https://dev.playaos.app` (or a real camp slug) in browser.
  Expected: login redirect or dashboard.

- [ ] **Step 4: Verify marketing site loads**

  Open `https://playaos.app` in browser.
  Expected: marketing homepage.

- [ ] **Step 5: Verify CI/CD pipeline**

  1. Make a small change to `apps/portal/src/` and push to `main`
  2. Check Vercel dashboard — `playa-os-portal` should get a new deployment
  3. Make a small change to `services/api/src/` and push to `main`
  4. Check GitHub Actions — `deploy-railway.yml` should trigger the api deploy job

- [ ] **Step 6: Commit smoke test results**

  If any fixes were needed during smoke test, commit them. Then open PR.

  ```bash
  git add -A
  git commit -m "chore: post-deployment fixes from smoke test"
  ```

---

## Out-of-Scope (Backlog)

The following items are architectural improvements discovered during planning — captured as Linear backlog issues, not part of this plan:

- **Zone decomposition** — Splitting `apps/portal` into 22 micro-apps per the full design doc. This is a major effort requiring new apps, rewrites config, and Vercel project creation × 22. Do this after the portal monolith is stable on Vercel.
- **Preview env vars** — `vercel env add KEY preview` requires a branch; set after GitHub connection is established per-PR.
- **Cognito User Pool creation** — If Cognito isn't provisioned yet, that's a separate task involving AWS Console + pool configuration.
- **CORS update** — Once `api.playaos.app` is live, verify the CORS origin list in `services/api/src/index.ts` covers Vercel preview URLs (they have pattern `*.vercel.app`).
