import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// playa-0i3qp.11.92: responses that carry or depend on the Supabase session must never sit in a shared cache.

type SetAll = (
  cookies: Array<{ name: string; value: string; options?: object }>,
  headers?: Record<string, string>,
) => void;

const { mockGetSession, mockGetUser, mockVerifySupabaseJwt, mockSupabaseClaimsToOrgContext, cookieBridge } = vi.hoisted(
  () => ({
    mockGetSession: vi.fn(),
    mockGetUser: vi.fn(),
    mockVerifySupabaseJwt: vi.fn(),
    mockSupabaseClaimsToOrgContext: vi.fn(),
    cookieBridge: { setAll: null as SetAll | null },
  }),
);

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn((_url: string, _key: string, options: { cookies: { setAll: SetAll } }) => {
    cookieBridge.setAll = options.cookies.setAll;
    return { auth: { getSession: mockGetSession, getUser: mockGetUser } };
  }),
}));

vi.mock("@playa-os/auth/supabase", () => ({
  extractBearerToken: () => null,
  looksLikeSupabaseJwt: (token: string) => token === "supabase-token",
  verifySupabaseJwt: (...args: unknown[]) => mockVerifySupabaseJwt(...args),
  supabaseClaimsToOrgContext: (...args: unknown[]) => mockSupabaseClaimsToOrgContext(...args),
}));

const { default: middleware } = await import("./middleware");

// What @supabase/ssr passes as setAll's second argument when it writes auth cookies.
const LIBRARY_CACHE_HEADERS = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
};
const SESSION_NO_STORE = "private, no-cache, no-store, max-age=0, must-revalidate";
const HOST = "my-camp.playaos.app";

function makeRequest(pathname: string, headers: Record<string, string> = {}) {
  return new NextRequest(`https://${HOST}${pathname}`, { headers: { host: HOST, ...headers } });
}

function mockValidSession() {
  mockVerifySupabaseJwt.mockResolvedValue({
    ok: true,
    claims: {
      sub: "00000000-0000-4000-8000-000000000001",
      aud: "authenticated",
      exp: 1,
      iat: 1,
      role: "authenticated",
    },
  });
  mockSupabaseClaimsToOrgContext.mockReturnValue({
    ok: true,
    context: {
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
      orgId: "00000000-0000-4000-8000-000000000002",
      profileId: "00000000-0000-4000-8000-000000000003",
      role: "member",
      email: "member@example.com",
      clientId: "oauth-client-1",
    },
  });
}

/** getUser rotates the token, as a real refresh does: cookies plus the library cache headers. */
function refreshOnGetUser(user: { id: string } | null) {
  mockGetUser.mockImplementation(async () => {
    cookieBridge.setAll?.([{ name: "sb-token", value: "fresh" }], LIBRARY_CACHE_HEADERS);
    return { data: { user }, error: null };
  });
}

describe("portal middleware cache headers", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-key");
    for (const mock of [mockGetSession, mockGetUser, mockVerifySupabaseJwt, mockSupabaseClaimsToOrgContext]) {
      mock.mockReset();
    }
    cookieBridge.setAll = null;
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    mockVerifySupabaseJwt.mockResolvedValue({ ok: false, reason: "invalid_signature" });
  });

  it("marks the login redirect private and no-store even when no cookie was rotated", async () => {
    const res = await middleware(makeRequest("/admin/dashboard"));

    expect(res.status).toBe(307);
    expect(res.headers.get("cache-control")).toBe(SESSION_NO_STORE);
    expect(res.headers.get("pragma")).toBe("no-cache");
    expect(res.headers.get("expires")).toBe("0");
  });

  it("marks the unauthenticated RSC 401 private and no-store", async () => {
    const res = await middleware(makeRequest("/admin/accounts", { rsc: "1" }));

    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe(SESSION_NO_STORE);
  });

  it("keeps the rotated cookies and no-store on the login redirect after a failed refresh", async () => {
    refreshOnGetUser(null);

    const res = await middleware(makeRequest("/member/dashboard", { "sec-fetch-dest": "document" }));

    expect(res.status).toBe(307);
    expect(res.cookies.get("sb-token")?.value).toBe("fresh");
    expect(res.headers.get("cache-control")).toBe(SESSION_NO_STORE);
  });

  it("forwards the library cache headers on a page response whose token was refreshed", async () => {
    mockValidSession();
    mockGetSession
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValueOnce({ data: { session: { access_token: "supabase-token" } }, error: null });
    refreshOnGetUser({ id: "00000000-0000-4000-8000-000000000001" });

    const res = await middleware(makeRequest("/member/dashboard", { "sec-fetch-dest": "document" }));

    expect(res.headers.get("location")).toBeNull();
    expect(res.cookies.get("sb-token")?.value).toBe("fresh");
    expect(res.headers.get("cache-control")).toBe(LIBRARY_CACHE_HEADERS["Cache-Control"]);
    expect(res.headers.get("pragma")).toBe("no-cache");
    expect(res.headers.get("expires")).toBe("0");
  });

  it("adds no cache headers to a page response when nothing was rotated", async () => {
    mockValidSession();
    mockGetSession.mockResolvedValue({ data: { session: { access_token: "supabase-token" } }, error: null });

    const res = await middleware(makeRequest("/member/dashboard"));

    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("cache-control")).toBeNull();
  });

  it("marks the per-user account settings redirect private and no-store", async () => {
    mockValidSession();
    mockGetSession.mockResolvedValue({ data: { session: { access_token: "supabase-token" } }, error: null });

    const res = await middleware(makeRequest("/member/settings/account"));

    expect(res.headers.get("location")).toBe(`https://${HOST}/account/settings`);
    expect(res.headers.get("cache-control")).toBe(SESSION_NO_STORE);
  });

  it("leaves public routes alone", async () => {
    const res = await middleware(makeRequest("/apply"));

    expect(res.headers.get("cache-control")).toBeNull();
  });
});
