import { NextRequest } from "next/server";

import { createServerClient } from "@supabase/ssr";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { updateSession } from "./middleware";

// Mock Supabase client
const mockGetUser = vi.fn();
const mockGetSession = vi.fn();
const mockFrom = vi.fn();
const mockSelect = vi.fn();
const mockEq = vi.fn();
const mockSingle = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: {
      getUser: mockGetUser,
      getSession: mockGetSession,
    },
    from: mockFrom,
  })),
}));

// Helper to create mock NextRequest
function createMockRequest(pathname: string, options?: { cookieHeader?: string }): NextRequest {
  const url = new URL(pathname, "http://localhost:3000");
  const init: ConstructorParameters<typeof NextRequest>[1] = options?.cookieHeader
    ? { headers: { Cookie: options.cookieHeader } }
    : {};
  return new NextRequest(url, init);
}

// Helper to create a mock JWT with role claim
function createMockJwt(role: string, options?: { exp?: number }): string {
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const claims: Record<string, unknown> = { user_role: role, sub: "user-123" };
  if (options?.exp !== undefined) claims.exp = options.exp;
  const payload = btoa(JSON.stringify(claims));
  const signature = "mock-signature";
  return `${header}.${payload}.${signature}`;
}

describe("updateSession middleware", () => {
  const origSupabaseUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origPublishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    process.env.SUPABASE_ANON_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    mockFrom.mockReturnValue({ select: mockSelect });
    mockSelect.mockReturnValue({ eq: mockEq });
    mockEq.mockReturnValue({ single: mockSingle });
    // Default: no JWT claims (triggers DB fallback)
    mockGetSession.mockResolvedValue({ data: { session: null } });
    // Restore env in case a test cleared it (integration + legacy names)
    if (origSupabaseUrl) process.env.SUPABASE_URL = origSupabaseUrl;
    if (origSupabaseUrl) process.env.NEXT_PUBLIC_SUPABASE_URL = origSupabaseUrl;
    if (origPublishableKey) process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = origPublishableKey;
    if (origPublishableKey) process.env.SUPABASE_PUBLISHABLE_KEY = origPublishableKey;
  });

  describe("app.wafflecamp.com subdomain redirect", () => {
    it("redirects app.wafflecamp.com to wafflecamp.com with 308", async () => {
      const url = new URL("/member/dashboard", "http://app.wafflecamp.com");
      const request = new NextRequest(url, { headers: { host: "app.wafflecamp.com" } });
      const response = await updateSession(request);

      expect(response.status).toBe(308);
      const location = response.headers.get("location");
      expect(location).toContain("wafflecamp.com");
      expect(location).toContain("/member/dashboard");
    });

    it("does NOT redirect api paths from app.wafflecamp.com", async () => {
      // API paths are excluded from the redirect
      const url = new URL("/api/webhooks/test", "http://app.wafflecamp.com");
      const request = new NextRequest(url, { headers: { host: "app.wafflecamp.com" } });
      // This will fall through to normal auth middleware processing
      const response = await updateSession(request);
      expect(response.status).not.toBe(308);
    });
  });

  describe("missing env", () => {
    it("returns next response when Supabase URL or anon key is missing", async () => {
      delete process.env.SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      delete process.env.SUPABASE_PUBLISHABLE_KEY;
      delete process.env.SUPABASE_ANON_KEY;

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
    });
  });

  it("gives the Supabase client a timeout-bounded fetch", async () => {
    await updateSession(createMockRequest("/login"));

    expect(createServerClient).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ global: { fetch: expect.any(Function) } }),
    );
  });

  describe("cookies.getAll callback", () => {
    it("invokes getAll from request cookies when Supabase calls it", async () => {
      let capturedGetAll: (() => unknown) | undefined;
      vi.mocked(createServerClient).mockImplementationOnce((_url, _key, options) => {
        capturedGetAll = options?.cookies?.getAll;
        return {
          auth: {
            getUser: mockGetUser,
            getSession: mockGetSession,
          },
          from: mockFrom,
        };
      });
      mockGetSession.mockResolvedValue({ data: { session: null } });

      const request = createMockRequest("/login");
      await updateSession(request);

      // Should have captured getAll; calling it returns the request's cookies
      expect(capturedGetAll).toBeDefined();
      const result = capturedGetAll?.();
      expect(Array.isArray(result)).toBe(true);
    });
  });

  describe("cookie setAll branch", () => {
    it("restores existing response cookies when setAll is invoked twice", async () => {
      vi.mocked(createServerClient).mockImplementationOnce((_url, _key, options) => {
        const setAll = options?.cookies?.setAll;
        return {
          auth: {
            getUser: mockGetUser,
            getSession: vi.fn(async () => {
              // Call setAll twice to trigger the existing-cookies restoration path (line 110)
              setAll?.([{ name: "sb-first", value: "v1", options: {} }], {});
              setAll?.([{ name: "sb-second", value: "v2", options: {} }], {});
              return mockGetSession();
            }),
          },
          from: mockFrom,
        };
      });
      mockGetSession.mockResolvedValue({ data: { session: null } });

      const request = createMockRequest("/login");
      const response = await updateSession(request);
      expect(response.status).toBe(200);
    });

    it("sets cookies on response when Supabase client invokes setAll", async () => {
      vi.mocked(createServerClient).mockImplementationOnce((_url, _key, options) => {
        const setAll = options?.cookies?.setAll;
        return {
          auth: {
            getUser: vi.fn(async () => {
              setAll?.([{ name: "sb-auth-token", value: "refreshed", options: {} }], {});
              return mockGetUser();
            }),
            getSession: vi.fn(async () => {
              setAll?.([{ name: "sb-auth-token", value: "refreshed", options: {} }], {});
              return mockGetSession();
            }),
          },
          from: mockFrom,
        };
      });
      mockGetSession.mockResolvedValue({ data: { session: { access_token: createMockJwt("member") } } });
      mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(200);
      const setCookie = response.headers.get("set-cookie");
      expect(setCookie).toBeTruthy();
      expect(setCookie).toContain("sb-auth-token");
    });
  });

  describe("public routes", () => {
    it.each([
      "/login",
      "/auth/callback",
      "/auth/verify",
      "/apply",
      "/support",
    ])("allows access to %s without authentication", async (route) => {
      mockGetUser.mockResolvedValue({ data: { user: null } });

      const request = createMockRequest(route);
      const response = await updateSession(request);

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
    });

    it("allows access to /apply/step-2 (nested public route)", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null } });

      const request = createMockRequest("/apply/step-2");
      const response = await updateSession(request);

      expect(response.status).toBe(200);
    });

    it("allows access to /support/contact (nested public route)", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null } });

      const request = createMockRequest("/support/contact");
      const response = await updateSession(request);

      expect(response.status).toBe(200);
    });
  });

  describe("protected routes - unauthenticated", () => {
    it("redirects to /login when accessing protected route without auth", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null } });

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      const location = response.headers.get("location");
      expect(location).toContain("/login");
      expect(location).toContain("redirect=%2Fmember%2Fdashboard");
    });

    it("redirects admin routes to /login when not authenticated", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null } });

      const request = createMockRequest("/admin/members");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      const location = response.headers.get("location");
      expect(location).toContain("/login");
    });

    it("redirects public-route prefix collisions to /login", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null } });

      const request = createMockRequest("/support-admin");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      const location = response.headers.get("location");
      expect(location).toContain("/login");
      expect(location).toContain("redirect=%2Fsupport-admin");
    });
  });

  describe("admin routes - role-based access", () => {
    it("allows admin users to access /admin routes", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      // JWT has admin role
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("admin") } },
      });

      const request = createMockRequest("/admin/members");
      const response = await updateSession(request);

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
    });

    it("redirects non-admin members from /admin to /member/dashboard", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("member") } },
      });

      const request = createMockRequest("/admin/members");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/member/dashboard");
    });

    it("redirects users without profile from /admin to /member/dashboard (DB fallback)", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      // JWT with user ID but no role claim - triggers DB fallback
      const header = btoa(JSON.stringify({ alg: "HS256" }));
      const payload = btoa(JSON.stringify({ sub: "user-123" })); // No user_role
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: `${header}.${payload}.sig` } },
      });
      mockSingle.mockResolvedValue({ data: null }); // No profile found

      const request = createMockRequest("/admin/settings");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/member/dashboard");
    });
  });

  describe("member routes - role-based access", () => {
    it("allows members to access /member routes", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("member") } },
      });

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(200);
    });

    it("allows admins to access /member routes", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("admin") } },
      });

      const request = createMockRequest("/member/profile");
      const response = await updateSession(request);

      expect(response.status).toBe(200);
    });

    it("redirects applicants from /member to /apply", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("applicant") } },
      });

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/apply");
    });

    it("redirects users without profile from /member to /apply (DB fallback)", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      // JWT with user ID but no role claim - triggers DB fallback
      const header = btoa(JSON.stringify({ alg: "HS256" }));
      const payload = btoa(JSON.stringify({ sub: "user-123" })); // No user_role
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: `${header}.${payload}.sig` } },
      });
      mockSingle.mockResolvedValue({ data: null }); // No profile found

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/apply");
    });
  });

  describe("JWT claims parsing", () => {
    it("handles invalid JWT payload (parseJwt catch) and redirects to login", async () => {
      mockGetSession.mockResolvedValue({
        data: {
          session: {
            access_token: `header.${btoa("x")}.sig`,
          },
        },
      });

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/login");
    });

    it("extracts role from JWT claims without DB query", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("admin") } },
      });

      const request = createMockRequest("/admin/dashboard");
      await updateSession(request);

      // Should NOT query database when JWT has role
      expect(mockFrom).not.toHaveBeenCalled();
    });

    it("falls back to DB query when JWT has no role claim", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-abc-123" } },
      });
      // JWT without role claim
      const header = btoa(JSON.stringify({ alg: "HS256" }));
      const payload = btoa(JSON.stringify({ sub: "user-abc-123" }));
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: `${header}.${payload}.sig` } },
      });
      mockSingle.mockResolvedValue({
        data: { role: "member" },
      });

      const request = createMockRequest("/member/dashboard");
      await updateSession(request);

      // Should query database as fallback
      expect(mockFrom).toHaveBeenCalledWith("profiles");
      expect(mockSelect).toHaveBeenCalledWith("id, role");
      expect(mockEq).toHaveBeenCalledWith("id", "user-abc-123");
    });

    it("treats expired JWT as unauthenticated and redirects to login", async () => {
      const expiredAt = Math.floor(Date.now() / 1000) - 60; // expired 1 minute ago
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("admin", { exp: expiredAt }) } },
      });

      const request = createMockRequest("/admin/members");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/login");
    });

    it("allows valid non-expired JWT through", async () => {
      const expiresIn = Math.floor(Date.now() / 1000) + 3600; // expires in 1 hour
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("admin", { exp: expiresIn }) } },
      });

      const request = createMockRequest("/admin/members");
      const response = await updateSession(request);

      expect(response.status).toBe(200);
    });

    it("redirects to login when no session exists", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: null },
      });
      mockGetSession.mockResolvedValue({ data: { session: null } });

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      // With no session, user should be redirected to login
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/login");
    });
  });

  describe("stale session (refresh_token_not_found / bad_jwt)", () => {
    it("clears cookies and redirects to login when session error is refresh_token_not_found", async () => {
      mockGetSession.mockResolvedValue({
        data: { session: null },
        error: { code: "refresh_token_not_found", message: "Stale" },
      });

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      const location = response.headers.get("location");
      expect(location).toContain("/login");
      expect(location).toContain("redirect=%2Fmember%2Fdashboard");
    });

    it("clears cookies and redirects to login when session error is bad_jwt", async () => {
      mockGetSession.mockResolvedValue({
        data: { session: null },
        error: { code: "bad_jwt", message: "Invalid JWT" },
      });

      const request = createMockRequest("/admin/settings");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/login");
    });

    it("clears cookies and redirects to login when session error is invalid refresh token", async () => {
      mockGetSession.mockResolvedValue({
        data: { session: null },
        error: { code: "invalid_grant", message: "Invalid Refresh Token: Already used" },
      });

      const request = createMockRequest("/admin/settings", {
        cookieHeader: "sb-access-token=abc; sb-refresh-token=def; other=keep",
      });
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/login");

      const setCookie = response.headers.getSetCookie?.() ?? response.headers.get("set-cookie");
      expect(setCookie).toBeDefined();
      const setCookieStr = Array.isArray(setCookie) ? setCookie.join("; ") : setCookie;
      expect(setCookieStr).toContain("sb-access-token");
      expect(setCookieStr).toContain("sb-refresh-token");
      expect(setCookieStr).toMatch(/max-age=0/i);
    });

    it("clears sb- cookies on response when request has Supabase cookies", async () => {
      mockGetSession.mockResolvedValue({
        data: { session: null },
        error: { code: "refresh_token_not_found", message: "Stale" },
      });

      const request = createMockRequest("/member/dashboard", {
        cookieHeader: "sb-access-token=abc; sb-refresh-token=def; other=keep",
      });
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      // Response should clear sb- cookies (Set-Cookie with maxAge=0)
      const setCookie = response.headers.getSetCookie?.() ?? response.headers.get("set-cookie");
      expect(setCookie).toBeDefined();
      const setCookieStr = Array.isArray(setCookie) ? setCookie.join("; ") : setCookie;
      expect(setCookieStr).toContain("sb-access-token");
      expect(setCookieStr).toContain("sb-refresh-token");
    });

    it("clears sb- cookies and returns 200 (no redirect) on stale session for public routes", async () => {
      mockGetSession.mockResolvedValue({
        data: { session: null },
        error: { code: "refresh_token_not_found", message: "Stale" },
      });

      const request = createMockRequest("/login", {
        cookieHeader: "sb-access-token=abc; sb-refresh-token=def; other=keep",
      });
      const response = await updateSession(request);

      // Public route — scrub cookies but no redirect
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
    });
  });

  describe("hasRole — unknown role fallback (lines 27-28)", () => {
    it("denies access to admin routes when JWT has an unrecognised role string", async () => {
      // An unknown role like "guest" maps to level 0 via the ?? 0 fallback in hasRole,
      // which is below admin (3), so /admin routes redirect to /member/dashboard.
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("guest") } },
      });

      const request = createMockRequest("/admin/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/member/dashboard");
    });

    it("denies access to member routes when JWT has an unrecognised role string", async () => {
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("guest") } },
      });

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/apply");
    });
  });

  describe("parseJwt — missing payload segment (line 41)", () => {
    it("treats a JWT with no second segment as unauthenticated and redirects to login", async () => {
      // A token with only one segment (no dots) means split('.')[1] is undefined → returns null, null
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: "nosegments" } },
      });

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/login");
    });
  });

  describe("parseJwt — no user_role claim (line 57)", () => {
    it("falls back to DB query when JWT payload has sub but no user_role field", async () => {
      // A valid JWT with sub but no user_role → role is null → DB fallback path
      const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
      const payload = btoa(JSON.stringify({ sub: "user-123" })); // no user_role
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: `${header}.${payload}.sig` } },
      });
      mockSingle.mockResolvedValue({ data: { role: "member" } });

      const request = createMockRequest("/member/dashboard");
      await updateSession(request);

      // DB was queried because JWT had no role claim
      expect(mockFrom).toHaveBeenCalledWith("profiles");
    });

    // Branch: line 57 `decoded.sub ?? null` right side — JWT has no sub field
    it("redirects to login when JWT payload has no sub field (line 57 ?? null right branch)", async () => {
      const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
      // No 'sub' field → decoded.sub is undefined → ?? null fires → userId = null
      const payload = btoa(JSON.stringify({ user_role: "admin" }));
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: `${header}.${payload}.sig` } },
      });

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      // userId is null → middleware redirects to login
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/login");
    });
  });

  describe("DB fallback error handling", () => {
    it("falls back to applicant role when profile query throws", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      const header = btoa(JSON.stringify({ alg: "HS256" }));
      const payload = btoa(JSON.stringify({ sub: "user-123" }));
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: `${header}.${payload}.sig` } },
      });
      mockSingle.mockRejectedValue(new Error("Database unavailable"));

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      // Fallback to applicant -> redirect to /apply
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/apply");
    });
  });

  describe("role hierarchy", () => {
    it("admin has access to member routes", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("admin") } },
      });

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(200);
    });

    it("member does not have access to admin routes", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("member") } },
      });

      const request = createMockRequest("/admin/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/member/dashboard");
    });

    it("applicant does not have access to member routes", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("applicant") } },
      });

      const request = createMockRequest("/member/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/apply");
    });

    it("treats unknown JWT role as level 0 and blocks admin access (line 27 ?? 0 branch)", async () => {
      // A JWT with an unrecognized role (not in ROLE_LEVELS) triggers the ?? 0 fallback
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("contractor") } },
      });

      const request = createMockRequest("/admin/members");
      const response = await updateSession(request);

      // "contractor" is not in ROLE_LEVELS → level = 0 → 0 < 3 (admin) → redirect
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/member/dashboard");
    });
  });
});

describe("hasRole — null userRole ?? 'applicant' fallback (B1 arm1)", () => {
  it("uses 'applicant' role level when JWT has no user_role field (B1 arm1: userRole is null)", async () => {
    // Build a JWT without a user_role field → parseJwt returns role: null
    // → hasRole(null, "member") → userRole ?? "applicant" arm1 fires
    const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const jwtWithNoRole = `${header}.${btoa(JSON.stringify({ sub: "user-456", exp }))}.mock-sig`;

    mockGetUser.mockResolvedValue({ data: { user: { id: "user-456" } } });
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: jwtWithNoRole } },
    });

    // /member/dashboard requires "member" role; null role → applicant level → redirect to /apply
    const request = createMockRequest("/member/dashboard");
    const response = await updateSession(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/apply");
  });
});
