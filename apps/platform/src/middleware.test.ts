import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetUser, mockCookieBridge } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockCookieBridge: {
    current: null as null | {
      setAll: (cookies: Array<{ name: string; value: string }>, headers?: Record<string, string>) => void;
    },
  },
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn((_url, _key, options) => {
    mockCookieBridge.current = options.cookies;
    return {
      auth: {
        getUser: mockGetUser,
      },
    };
  }),
}));

const { default: middleware } = await import("./middleware");

// What @supabase/ssr passes as setAll's second argument when it writes auth cookies.
const LIBRARY_CACHE_HEADERS = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
};

function makeRequest(path: string) {
  return new NextRequest(`https://app.playaos.app${path}`);
}

describe("platform middleware", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-key");
    mockGetUser.mockReset();
    mockCookieBridge.current = null;
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
  });

  it("passes public routes without checking Supabase auth", async () => {
    const response = await middleware(makeRequest("/login"));

    expect(mockGetUser).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
  });

  it("lets a signed-out browser log batch reach the Axiom proxy without a session lookup", async () => {
    const request = new NextRequest("https://app.playaos.app/api/axiom", { method: "POST", body: "[]" });
    const response = await middleware(request);

    expect(mockGetUser).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("redirects protected routes to login with the original query string", async () => {
    const response = await middleware(makeRequest("/orgs/new?step=2"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/login?return_to=%2Forgs%2Fnew%3Fstep%3D2");
  });

  it("propagates refreshed Supabase cookies onto redirects", async () => {
    mockGetUser.mockImplementation(async () => {
      mockCookieBridge.current?.setAll([{ name: "sb-token", value: "fresh" }]);
      return { data: { user: null }, error: null };
    });

    const response = await middleware(makeRequest("/orgs"));

    expect(response.cookies.get("sb-token")?.value).toBe("fresh");
  });

  // playa-0i3qp.11.92: the login redirect depends on the session, so no shared cache may keep it.
  it("marks the login redirect private and no-store even when no cookie was rotated", async () => {
    const response = await middleware(makeRequest("/orgs"));

    expect(response.status).toBe(307);
    expect(response.headers.get("cache-control")).toBe("private, no-cache, no-store, max-age=0, must-revalidate");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("expires")).toBe("0");
  });

  it("keeps the library cache headers on a redirect that carries refreshed cookies", async () => {
    mockGetUser.mockImplementation(async () => {
      mockCookieBridge.current?.setAll([{ name: "sb-token", value: "fresh" }], LIBRARY_CACHE_HEADERS);
      return { data: { user: null }, error: null };
    });

    const response = await middleware(makeRequest("/orgs"));

    expect(response.cookies.get("sb-token")?.value).toBe("fresh");
    expect(response.headers.get("cache-control")).toMatch(/^private, .*no-store/);
    expect(response.headers.get("pragma")).toBe("no-cache");
  });

  it("keeps its own no-store headers on an authenticated request whose token was refreshed", async () => {
    mockGetUser.mockImplementation(async () => {
      mockCookieBridge.current?.setAll([{ name: "sb-token", value: "fresh" }], LIBRARY_CACHE_HEADERS);
      return { data: { user: { id: "00000000-0000-4000-8000-000000000001" } }, error: null };
    });

    const response = await middleware(makeRequest("/orgs"));

    expect(response.status).toBe(200);
    expect(response.cookies.get("sb-token")?.value).toBe("fresh");
    expect(response.headers.get("cache-control")).toBe("private, no-cache, no-store, must-revalidate");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("expires")).toBe("0");
  });

  it("allows authenticated requests with no-store headers", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "00000000-0000-4000-8000-000000000001" } },
      error: null,
    });

    const response = await middleware(makeRequest("/orgs"));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-cache, no-store, must-revalidate");
  });
});
