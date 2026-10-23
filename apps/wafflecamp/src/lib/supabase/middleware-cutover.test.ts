// @vitest-environment node
import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { backend, getSession, getProxyMember, getProfileById, from, refresh } = vi.hoisted(() => ({
  backend: { value: "legacy" },
  getSession: vi.fn(),
  getProxyMember: vi.fn(),
  getProfileById: vi.fn(),
  from: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({ auth: { getSession }, from })),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backend.value }));
vi.mock("@/lib/playaos/proxy-member", () => ({ getProxyMember }));
vi.mock("@/lib/queries", () => ({ getProfileById, PROFILE_FIELDS: { forRole: "role" } }));
vi.mock("@/lib/playaos/oauth/token-endpoint", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/playaos/oauth/token-endpoint")>()),
  refresh,
}));

import { readSessionCookie, SESSION_COOKIE_NAME, sessionCookieWrites } from "@/lib/playaos/oauth/session-cookie";
import { TokenEndpointError } from "@/lib/playaos/oauth/token-endpoint";

import { updateSession } from "./middleware";

function jwt(claims: Record<string, unknown>): string {
  return `${btoa(JSON.stringify({ alg: "HS256" }))}.${btoa(JSON.stringify(claims))}.sig`;
}

function withToken(token: string) {
  getSession.mockResolvedValue({ data: { session: { access_token: token } }, error: null });
}

async function run(pathname: string) {
  return updateSession(new NextRequest(new URL(pathname, "http://localhost:3000")));
}

const MEMBER = {
  id: "user-123",
  email: "a@example.com",
  name: "A",
  role: "member",
  adminRoles: [] as string[],
  isDeveloper: false,
  profilePhotoPath: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost:54321";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "anon";
  process.env.PLAYAOS_SESSION_SECRET = "s".repeat(32);
  getProfileById.mockResolvedValue({ data: { role: "member", admin_roles: [], is_developer: false } });
});

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A request carrying a sealed PlayaOS session cookie. */
function sealedRequest(pathname: string, accessToken: string, expiresAt = nowSeconds() + 3600) {
  const [write] = sessionCookieWrites({ accessToken, refreshToken: "rt-1", expiresAt }, []);
  return new NextRequest(new URL(pathname, "http://localhost:3000"), {
    headers: { cookie: `${SESSION_COOKIE_NAME}=${write?.value ?? ""}` },
  });
}

async function runPlayaos(pathname: string, accessToken: string, expiresAt?: number) {
  return updateSession(sealedRequest(pathname, accessToken, expiresAt));
}

describe("updateSession under PLAYAOS_BACKEND=playaos", () => {
  beforeEach(() => {
    backend.value = "playaos";
  });

  it("keeps the independent app host instead of redirecting to the legacy apex", async () => {
    const response = await updateSession(
      new NextRequest("https://app.wafflecamp.com/member/dashboard", { headers: { host: "app.wafflecamp.com" } }),
    );

    expect(new URL(response.headers.get("location") ?? "").host).toBe("app.wafflecamp.com");
    expect(getSession).not.toHaveBeenCalled();
  });

  it("never reads the legacy Supabase session", async () => {
    await runPlayaos("/member/dashboard", jwt({ sub: "user-123", profile_role: "member" }));

    expect(getSession).not.toHaveBeenCalled();
  });

  it("decides from the profile_role claim alone without any member lookup", async () => {
    const response = await runPlayaos("/admin/dashboard", jwt({ sub: "user-123", profile_role: "admin" }));

    expect(response.headers.get("location")).toBeNull();
    expect(getProxyMember).not.toHaveBeenCalled();
    expect(getProfileById).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it("ignores the legacy user_role claim", async () => {
    getProxyMember.mockResolvedValue(MEMBER);

    const response = await runPlayaos("/admin/payments", jwt({ sub: "user-123", user_role: "admin" }));

    expect(response.headers.get("location")).toContain("/member/dashboard");
  });

  it("resolves a missing role claim from PlayaOS, never the legacy profiles table", async () => {
    const token = jwt({ sub: "user-123" });
    getProxyMember.mockResolvedValue(MEMBER);

    const response = await runPlayaos("/member/dashboard", token);

    expect(response.headers.get("location")).toBeNull();
    expect(getProxyMember).toHaveBeenCalledWith(token);
    expect(getProfileById).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it("treats an unknown PlayaOS member as an applicant", async () => {
    getProxyMember.mockResolvedValue(null);

    const response = await runPlayaos("/member/dashboard", jwt({ sub: "user-123" }));

    expect(response.headers.get("location")).toContain("/apply");
  });

  it("falls back to applicant when the PlayaOS lookup fails", async () => {
    getProxyMember.mockRejectedValue(new Error("api down"));

    const response = await runPlayaos("/member/dashboard", jwt({ sub: "user-123" }));

    expect(response.headers.get("location")).toContain("/apply");
    expect(getProfileById).not.toHaveBeenCalled();
  });

  it("admits a scoped admin to /admin from PlayaOS adminRoles", async () => {
    getProxyMember.mockResolvedValue({ ...MEMBER, adminRoles: ["finance"] });

    const response = await runPlayaos("/admin/payments", jwt({ sub: "user-123", profile_role: "member" }));

    expect(response.headers.get("location")).toBeNull();
    expect(getProfileById).not.toHaveBeenCalled();
  });

  it("admits a developer to /admin from PlayaOS isDeveloper", async () => {
    getProxyMember.mockResolvedValue({ ...MEMBER, isDeveloper: true });

    const response = await runPlayaos("/admin/payments", jwt({ sub: "user-123", profile_role: "member" }));

    expect(response.headers.get("location")).toBeNull();
  });

  it("redirects a plain member away from /admin", async () => {
    getProxyMember.mockResolvedValue(MEMBER);

    const response = await runPlayaos("/admin/payments", jwt({ sub: "user-123", profile_role: "member" }));

    expect(response.headers.get("location")).toContain("/member/dashboard");
    expect(getProfileById).not.toHaveBeenCalled();
  });

  it("redirects away from /admin when the PlayaOS lookup fails", async () => {
    getProxyMember.mockRejectedValue(new Error("api down"));

    const response = await runPlayaos("/admin/payments", jwt({ sub: "user-123", profile_role: "member" }));

    expect(response.headers.get("location")).toContain("/member/dashboard");
  });

  it("makes one PlayaOS call when both the role and the admin gate need it", async () => {
    getProxyMember.mockResolvedValue({ ...MEMBER, adminRoles: ["operations"] });

    const response = await runPlayaos("/admin/logistics", jwt({ sub: "user-123" }));

    expect(response.headers.get("location")).toBeNull();
    expect(getProxyMember).toHaveBeenCalledTimes(1);
  });

  it("does not look anything up on public routes", async () => {
    await runPlayaos("/apply", jwt({ sub: "user-123" }));

    expect(getProxyMember).not.toHaveBeenCalled();
    expect(getProfileById).not.toHaveBeenCalled();
  });

  it("sends an unauthenticated visitor to PlayaOS sign-in with the full path as next", async () => {
    const response = await run("/member/shifts?week=2");

    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/auth/playaos/start");
    expect(location.searchParams.get("next")).toBe("/member/shifts?week=2");
  });

  it("treats a tampered session cookie as signed out", async () => {
    const request = new NextRequest(new URL("/member/dashboard", "http://localhost:3000"), {
      headers: { cookie: `${SESSION_COOKIE_NAME}=forged` },
    });

    const response = await updateSession(request);

    expect(response.headers.get("location")).toContain("/auth/playaos/start");
  });

  it("passes /auth/playaos/* through untouched, even with a session due for refresh", async () => {
    const response = await runPlayaos("/auth/playaos/callback", jwt({ sub: "user-123" }), nowSeconds() + 5);

    expect(response.headers.get("location")).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("does not refresh a session with more than a minute left", async () => {
    await runPlayaos("/member/dashboard", jwt({ sub: "user-123", profile_role: "member" }), nowSeconds() + 120);

    expect(refresh).not.toHaveBeenCalled();
  });

  describe("refresh", () => {
    const refreshedToken = jwt({ sub: "user-123", profile_role: "member", v: 2 });

    it("refreshes a session expiring within 60s and writes it to the request and the response", async () => {
      refresh.mockResolvedValue({ accessToken: refreshedToken, refreshToken: "rt-2", expiresAt: nowSeconds() + 3600 });

      const response = await runPlayaos("/member/dashboard", jwt({ sub: "user-123" }), nowSeconds() + 30);

      expect(refresh).toHaveBeenCalledWith("rt-1");
      const setCookie = response.cookies.get(SESSION_COOKIE_NAME);
      expect(setCookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/" });
      expect(readSessionCookie([{ name: SESSION_COOKIE_NAME, value: setCookie?.value ?? "" }])).toMatchObject({
        accessToken: refreshedToken,
        refreshToken: "rt-2",
      });
      // Forwarded request headers carry the new cookie, so server components read the fresh token.
      const forwarded = response.headers.get("x-middleware-request-cookie") ?? "";
      expect(forwarded).toContain(`${SESSION_COOKIE_NAME}=${setCookie?.value}`);
      // The role came from the refreshed token, not the stale one.
      expect(getProxyMember).not.toHaveBeenCalled();
    });

    it("persists the refreshed cookie on a gate redirect too", async () => {
      refresh.mockResolvedValue({ accessToken: refreshedToken, refreshToken: "rt-2", expiresAt: nowSeconds() + 3600 });
      getProxyMember.mockResolvedValue(MEMBER);

      const response = await runPlayaos("/admin/payments", jwt({ sub: "user-123" }), nowSeconds() + 30);

      expect(response.headers.get("location")).toContain("/member/dashboard");
      expect(response.cookies.get(SESSION_COOKIE_NAME)?.value).toBeTruthy();
    });

    it("on failure with an expired token: no cookie change, redirect to start", async () => {
      refresh.mockRejectedValue(new TokenEndpointError(400, "invalid_grant"));

      const response = await runPlayaos("/member/dashboard", jwt({ sub: "user-123" }), nowSeconds() - 10);

      expect(response.headers.get("location")).toContain("/auth/playaos/start");
      expect(response.headers.get("set-cookie")).toBeNull();
    });

    it("on failure while the token is still valid: keeps using it, no cookie change", async () => {
      refresh.mockRejectedValue(new Error("network"));

      const response = await runPlayaos(
        "/member/dashboard",
        jwt({ sub: "user-123", profile_role: "member" }),
        nowSeconds() + 30,
      );

      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("set-cookie")).toBeNull();
    });

    it("on failure on a public route: passes through without a cookie change", async () => {
      refresh.mockRejectedValue(new TokenEndpointError(400, "invalid_grant"));

      const response = await runPlayaos("/apply", jwt({ sub: "user-123" }), nowSeconds() - 10);

      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("set-cookie")).toBeNull();
    });

    it("answers 401 instead of redirecting for API routes", async () => {
      refresh.mockRejectedValue(new TokenEndpointError(400, "invalid_grant"));

      const response = await runPlayaos("/api/storage/upload", jwt({ sub: "user-123" }), nowSeconds() - 10);

      expect(response.status).toBe(401);
    });
  });
});

describe("updateSession under PLAYAOS_BACKEND=legacy", () => {
  beforeEach(() => {
    backend.value = "legacy";
  });

  it("keeps the legacy profile fallback and never calls PlayaOS", async () => {
    withToken(jwt({ sub: "user-123" }));

    const response = await run("/member/dashboard");

    expect(response.headers.get("location")).toBeNull();
    expect(getProfileById).toHaveBeenCalledWith(expect.anything(), "user-123", "role");
    expect(getProxyMember).not.toHaveBeenCalled();
  });

  it("keeps the legacy admin-portal profile read", async () => {
    withToken(jwt({ sub: "user-123", user_role: "member" }));
    getProfileById.mockResolvedValue({ data: { role: "member", admin_roles: ["finance"], is_developer: false } });

    const response = await run("/admin/payments");

    expect(response.headers.get("location")).toBeNull();
    expect(getProfileById).toHaveBeenCalledWith(expect.anything(), "user-123", "role, admin_roles, is_developer");
    expect(getProxyMember).not.toHaveBeenCalled();
  });
});
