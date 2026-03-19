import type { NextRequest } from "next/server";

import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: vi.fn((handler) => handler),
  createRouteMatcher: vi.fn(
    (patterns: string[]) => (req: NextRequest) => patterns.some((p) => req.nextUrl.pathname.startsWith(p)),
  ),
}));

import { authMiddleware } from "./middleware";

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
});
