import { NextRequest } from "next/server";

import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => {
  return {
    clerkMiddleware: (handler: (...args: unknown[]) => unknown) => handler,
    createRouteMatcher: (routes: string[]) => (req: NextRequest) =>
      routes.some((route) => {
        const base = route.replace(/\(.*\)$/, "");
        return req.nextUrl.pathname === base || req.nextUrl.pathname.startsWith(base.endsWith("/") ? base : `${base}/`);
      }),
  };
});

const { default: proxy } = await import("./proxy");

const handler = proxy as unknown as (auth: ReturnType<typeof makeAuth>, req: NextRequest) => Promise<Response>;

function makeRequest(path: string, host = "camp-name.playaos.app") {
  return new NextRequest(`https://${host}${path}`, { headers: { host } });
}

function makeAuth() {
  return {
    protect: vi.fn(),
  };
}

describe("root proxy", () => {
  it("redirects org-host platform routes to app host while preserving path and query", async () => {
    const auth = makeAuth();
    const req = makeRequest("/billing?tab=invoices", "my-camp.playaos.app");

    const res = await handler(auth, req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.playaos.app/billing?tab=invoices");
    expect(auth.protect).not.toHaveBeenCalled();
  });

  it("redirects platform root to dashboard", async () => {
    const auth = makeAuth();
    const req = makeRequest("/", "app.playaos.app");

    const res = await handler(auth, req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.playaos.app/dashboard");
    expect(auth.protect).not.toHaveBeenCalled();
  });

  it("rewrites org portal root to camp landing", async () => {
    const auth = makeAuth();
    const req = makeRequest("/", "my-camp.playaos.app");

    const res = await handler(auth, req);

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-rewrite")).toBe("https://my-camp.playaos.app/camp");
  });

  it("redirects legacy marketing /m to root", async () => {
    const auth = makeAuth();
    const req = makeRequest("/m", "playaos.app");

    const res = await handler(auth, req);

    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://playaos.app/");
  });

  it("redirects marketing-host platform routes to app host while preserving path and query", async () => {
    const auth = makeAuth();
    const req = makeRequest("/dashboard?tab=overview", "playaos.app");

    const res = await handler(auth, req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.playaos.app/dashboard?tab=overview");
    expect(auth.protect).not.toHaveBeenCalled();
  });

  it("passes marketing root through without rewrite", async () => {
    const auth = makeAuth();
    const req = makeRequest("/", "playaos.app");

    const res = await handler(auth, req);

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
  });
});
