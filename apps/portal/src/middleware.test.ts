import { NextRequest } from "next/server";

import { describe, expect, it, vi } from "vitest";

// Mock clerkMiddleware to expose our inner handler directly for testing
vi.mock("@clerk/nextjs/server", () => {
  return {
    // Returns the handler unwrapped so we can call (auth, request) in tests
    clerkMiddleware: (handler: (...args: unknown[]) => unknown) => handler,
    createRouteMatcher: (routes: string[]) => (req: NextRequest) =>
      routes.some((r) => {
        const base = r.replace(/\(.*\)$/, "");
        return req.nextUrl.pathname === base || req.nextUrl.pathname.startsWith(base.endsWith("/") ? base : `${base}/`);
      }),
  };
});

// Dynamic import so vi.mock runs first
const { default: middleware } = await import("./middleware");

// The middleware export is the unwrapped handler due to our mock
const handler = middleware as unknown as (auth: ReturnType<typeof makeAuth>, req: NextRequest) => Promise<Response>;

function makeRequest(pathname: string, host = "camp-name.playaos.app") {
  return new NextRequest(`https://${host}${pathname}`, { headers: { host } });
}

function makeAuth(userId: string | null = "user_123", profileStatus?: string) {
  return {
    protect: vi.fn(async (_opts?: { unauthenticatedUrl?: string }) => {
      if (!userId) throw Object.assign(new Error("Unauthenticated"), { status: 401 });
      return {
        sessionClaims: {
          publicMetadata: profileStatus ? { status: profileStatus } : {},
        },
      };
    }),
    userId,
  };
}

describe("portal middleware", () => {
  it("passes /login without calling auth.protect", async () => {
    const auth = makeAuth(null);
    const req = makeRequest("/login");
    await handler(auth, req);
    expect(auth.protect).not.toHaveBeenCalled();
  });

  it("passes /apply without calling auth.protect", async () => {
    const auth = makeAuth(null);
    const req = makeRequest("/apply");
    await handler(auth, req);
    expect(auth.protect).not.toHaveBeenCalled();
  });

  it("calls auth.protect on a protected route", async () => {
    const auth = makeAuth("user_123");
    const req = makeRequest("/admin/dashboard");
    await handler(auth, req);
    expect(auth.protect).toHaveBeenCalled();
  });

  it("passes unauthenticatedUrl with /login?redirect= on protected route", async () => {
    const auth = makeAuth("user_123");
    const req = makeRequest("/admin/dashboard", "my-camp.playaos.app");
    await handler(auth, req);
    const [opts] = auth.protect.mock.calls[0];
    expect(opts?.unauthenticatedUrl).toContain("/login");
    expect(opts?.unauthenticatedUrl).toContain("redirect=%2Fadmin%2Fdashboard");
  });

  it("sets x-org-host to the full org hostname", async () => {
    const auth = makeAuth("user_123");
    const req = makeRequest("/admin/dashboard", "my-camp.playaos.app");
    const res = await handler(auth, req);
    expect(res).toBeDefined();
    // NextResponse forwards request headers with x-middleware-request- prefix
    expect(res.headers.get("x-middleware-request-x-org-host")).toBe(req.headers.get("host"));
  });

  it("normalizes localhost dev to a full org hostname", async () => {
    const auth = makeAuth("user_123");
    const req = makeRequest("/admin/dashboard", "localhost");
    const res = await handler(auth, req);
    expect(res).toBeDefined();
    expect(res.headers.get("x-middleware-request-x-org-host")).toBe(
      // Default fallback mirrors the middleware: `playaos.app` when
      // NEXT_PUBLIC_BASE_DOMAIN is unset.
      `${process.env.DEV_ORG_SLUG ?? "dev"}.${process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app"}`,
    );
  });

  it("redirects platform routes to the admin dashboard", async () => {
    const auth = makeAuth("user_123");
    const req = makeRequest("/dashboard", "my-camp.playaos.app");
    const res = await handler(auth, req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/admin/dashboard");
    expect(auth.protect).not.toHaveBeenCalled();
  });

  it("redirects deactivated users to login with account_deactivated", async () => {
    const auth = makeAuth("user_123", "inactive");
    const req = makeRequest("/member/dashboard", "my-camp.playaos.app");
    const res = await handler(auth, req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login?error=account_deactivated");
  });
});
