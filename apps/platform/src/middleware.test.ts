import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetUser, mockCookieBridge } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockCookieBridge: { current: null as null | { setAll: (cookies: Array<{ name: string; value: string }>) => void } },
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
