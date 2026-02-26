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
  const init: RequestInit = options?.cookieHeader ? { headers: { Cookie: options.cookieHeader } } : {};
  return new NextRequest(url, init);
}

// Helper to generate valid Storyblok preview token params
const TEST_PREVIEW_TOKEN = "test-preview-token";
async function storyblokPreviewParams(): Promise<string> {
  const spaceId = "12345";
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const data = new TextEncoder().encode(`${spaceId}:${TEST_PREVIEW_TOKEN}:${timestamp}`);
  const hashBuffer = await crypto.subtle.digest("SHA-1", data);
  const token = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `_storyblok=1&_storyblok_tk[space_id]=${spaceId}&_storyblok_tk[timestamp]=${timestamp}&_storyblok_tk[token]=${token}`;
}

// Helper to create a mock JWT with role claim
function createMockJwt(role: string): string {
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = btoa(JSON.stringify({ user_role: role, sub: "user-123" }));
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
    process.env.STORYBLOK_PREVIEW_TOKEN = TEST_PREVIEW_TOKEN;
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

  describe("cookie setAll branch", () => {
    it("sets cookies on response when Supabase client invokes setAll", async () => {
      vi.mocked(createServerClient).mockImplementationOnce((_url, _key, options) => {
        const setAll = options?.cookies?.setAll;
        return {
          auth: {
            getUser: vi.fn(async () => {
              setAll?.([{ name: "sb-auth-token", value: "refreshed", options: {} }]);
              return mockGetUser();
            }),
            getSession: vi.fn(async () => {
              setAll?.([{ name: "sb-auth-token", value: "refreshed", options: {} }]);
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
  });

  describe("Storyblok Visual Editor", () => {
    it.each([
      "/pay-dues-page",
      "/member-pay-dues",
    ])("redirects %s to /member/pay-dues when _storyblok is present", async (route) => {
      const params = await storyblokPreviewParams();
      const request = createMockRequest(`${route}?${params}`);
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      const location = response.headers.get("location");
      expect(location).toContain("/member/pay-dues");
      expect(location).toContain("_storyblok=");
    });

    it("bypasses auth for protected routes with valid preview token", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null } });

      const params = await storyblokPreviewParams();
      const request = createMockRequest(`/member/pay-dues?${params}`);
      const response = await updateSession(request);

      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
    });

    it("does not bypass auth with invalid preview token", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null } });
      mockGetSession.mockResolvedValue({ data: { session: null } });

      const request = createMockRequest(
        "/member/pay-dues?_storyblok=1&_storyblok_tk[space_id]=12345&_storyblok_tk[timestamp]=9999999999&_storyblok_tk[token]=invalid",
      );
      const response = await updateSession(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/login");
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

    it("allows super_admin users to access /admin routes", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("super_admin") } },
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

    it("allows super_admins to access /member routes", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("super_admin") } },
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
      expect(mockSelect).toHaveBeenCalledWith("role");
      expect(mockEq).toHaveBeenCalledWith("id", "user-abc-123");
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
    it("super_admin has access to admin routes", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: createMockJwt("super_admin") } },
      });

      const request = createMockRequest("/admin/dashboard");
      const response = await updateSession(request);

      expect(response.status).toBe(200);
    });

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
  });
});
