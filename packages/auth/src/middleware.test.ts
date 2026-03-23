import type { NextRequest } from "next/server";

import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: vi.fn((handler) => handler),
  createRouteMatcher: vi.fn(
    (patterns: string[]) => (req: NextRequest) => patterns.some((p) => req.nextUrl.pathname.startsWith(p)),
  ),
}));

import { authMiddleware } from "./middleware";

function makeReq(pathname: string): NextRequest {
  return { nextUrl: { pathname } } as unknown as NextRequest;
}

describe("authMiddleware", () => {
  it("exports authMiddleware as a function", () => {
    expect(typeof authMiddleware).toBe("function");
  });

  it("returns a function when called with options", () => {
    const mw = authMiddleware({ publicRoutes: ["/login"] });
    expect(typeof mw).toBe("function");
  });

  it("returns a function when called with no arguments", () => {
    const mw = authMiddleware();
    expect(typeof mw).toBe("function");
  });

  it("calls auth.protect() for non-public routes", async () => {
    const mw = authMiddleware({ publicRoutes: ["/login"] }) as unknown as (
      auth: { protect: () => Promise<void> },
      req: NextRequest,
    ) => Promise<void>;

    const protect = vi.fn().mockResolvedValue(undefined);
    await mw({ protect }, makeReq("/dashboard"));
    expect(protect).toHaveBeenCalledOnce();
  });

  it("does not call auth.protect() for public routes", async () => {
    const mw = authMiddleware({ publicRoutes: ["/login"] }) as unknown as (
      auth: { protect: () => Promise<void> },
      req: NextRequest,
    ) => Promise<void>;

    const protect = vi.fn().mockResolvedValue(undefined);
    await mw({ protect }, makeReq("/login"));
    expect(protect).not.toHaveBeenCalled();
  });

  it("returns early for ignored routes without calling auth.protect()", async () => {
    const mw = authMiddleware({ publicRoutes: [], ignoredRoutes: ["/health"] }) as unknown as (
      auth: { protect: () => Promise<void> },
      req: NextRequest,
    ) => Promise<void>;

    const protect = vi.fn().mockResolvedValue(undefined);
    await mw({ protect }, makeReq("/health"));
    expect(protect).not.toHaveBeenCalled();
  });
});
