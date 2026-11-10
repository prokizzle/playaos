// @vitest-environment node
import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// playa-0i3qp.11.92: responses that carry or depend on the session must never sit in a shared cache.

type SetAll = (
  cookies: Array<{ name: string; value: string; options?: object }>,
  headers?: Record<string, string>,
) => void;

const { backend, getSession, getProxyMember, getProfileById, refresh, cookieBridge } = vi.hoisted(() => ({
  backend: { value: "legacy" },
  getSession: vi.fn(),
  getProxyMember: vi.fn(),
  getProfileById: vi.fn(),
  refresh: vi.fn(),
  cookieBridge: { setAll: null as SetAll | null },
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn((_url: string, _key: string, options: { cookies: { setAll: SetAll } }) => {
    cookieBridge.setAll = options.cookies.setAll;
    return { auth: { getSession } };
  }),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backend.value }));
vi.mock("@/lib/playaos/proxy-member", () => ({ getProxyMember }));
vi.mock("@/lib/queries", () => ({ getProfileById, PROFILE_FIELDS: { forRole: "role" } }));
vi.mock("@/lib/playaos/oauth/token-endpoint", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/playaos/oauth/token-endpoint")>()),
  refresh,
}));

import { SESSION_COOKIE_NAME, sessionCookieWrites } from "@/lib/playaos/oauth/session-cookie";

import { updateSession } from "./middleware";

// What @supabase/ssr passes as setAll's second argument when it writes auth cookies.
const LIBRARY_CACHE_HEADERS = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
};
const SESSION_NO_STORE = "private, no-cache, no-store, max-age=0, must-revalidate";

function jwt(claims: Record<string, unknown>): string {
  return `${btoa(JSON.stringify({ alg: "HS256" }))}.${btoa(JSON.stringify(claims))}.sig`;
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

function legacyRequest(pathname: string) {
  return new NextRequest(new URL(pathname, "http://localhost:3000"));
}

/** getSession rotates the token, as a real refresh does: cookies plus the library cache headers. */
function refreshingSession(accessToken: string | null) {
  getSession.mockImplementation(async () => {
    cookieBridge.setAll?.([{ name: "sb-token", value: "fresh" }], LIBRARY_CACHE_HEADERS);
    return { data: { session: accessToken ? { access_token: accessToken } : null }, error: null };
  });
}

function sealedRequest(pathname: string, accessToken: string, expiresAt = nowSeconds() + 3600) {
  const [write] = sessionCookieWrites({ accessToken, refreshToken: "rt-1", expiresAt }, []);
  return new NextRequest(new URL(pathname, "http://localhost:3000"), {
    headers: { cookie: `${SESSION_COOKIE_NAME}=${write?.value ?? ""}` },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  cookieBridge.setAll = null;
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost:54321";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "anon";
  process.env.PLAYAOS_SESSION_SECRET = "s".repeat(32);
  getSession.mockResolvedValue({ data: { session: null }, error: null });
  getProfileById.mockResolvedValue({ data: { role: "member", admin_roles: [], is_developer: false } });
});

describe("legacy Supabase session cache headers", () => {
  beforeEach(() => {
    backend.value = "legacy";
  });

  it("marks the login redirect private and no-store even when no cookie was rotated", async () => {
    const response = await updateSession(legacyRequest("/member/dashboard"));

    expect(response.headers.get("location")).toContain("/login");
    expect(response.headers.get("cache-control")).toBe(SESSION_NO_STORE);
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("expires")).toBe("0");
  });

  it("forwards the library cache headers on a page whose token was refreshed", async () => {
    refreshingSession(jwt({ sub: "user-123", user_role: "member" }));

    const response = await updateSession(legacyRequest("/member/dashboard"));

    expect(response.headers.get("location")).toBeNull();
    expect(response.cookies.get("sb-token")?.value).toBe("fresh");
    expect(response.headers.get("cache-control")).toBe(LIBRARY_CACHE_HEADERS["Cache-Control"]);
    expect(response.headers.get("pragma")).toBe("no-cache");
  });

  it("forwards the library cache headers on a public page whose token was refreshed", async () => {
    refreshingSession(null);

    const response = await updateSession(legacyRequest("/"));

    expect(response.cookies.get("sb-token")?.value).toBe("fresh");
    expect(response.headers.get("cache-control")).toBe(LIBRARY_CACHE_HEADERS["Cache-Control"]);
  });

  it("leaves a public page alone when nothing was rotated", async () => {
    const response = await updateSession(legacyRequest("/"));

    expect(response.headers.get("cache-control")).toBeNull();
  });

  it("marks a role-gate redirect private and no-store", async () => {
    getSession.mockResolvedValue({
      data: { session: { access_token: jwt({ sub: "user-123", user_role: "applicant" }) } },
    });

    const response = await updateSession(legacyRequest("/member/dashboard"));

    expect(response.headers.get("location")).toContain("/apply");
    expect(response.headers.get("cache-control")).toBe(SESSION_NO_STORE);
  });
});

describe("PlayaOS session cache headers", () => {
  beforeEach(() => {
    backend.value = "playaos";
  });

  it("marks the redirect to /auth/playaos/start private and no-store", async () => {
    const response = await updateSession(legacyRequest("/member/dashboard"));

    expect(response.headers.get("location")).toContain("/auth/playaos/start");
    expect(response.headers.get("cache-control")).toBe(SESSION_NO_STORE);
  });

  it("marks the unauthenticated API 401 private and no-store", async () => {
    const response = await updateSession(legacyRequest("/api/member/shifts"));

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe(SESSION_NO_STORE);
  });

  it("marks a role-gate redirect private and no-store", async () => {
    const response = await updateSession(
      sealedRequest("/member/dashboard", jwt({ sub: "u", profile_role: "applicant" })),
    );

    expect(response.headers.get("location")).toContain("/apply");
    expect(response.headers.get("cache-control")).toBe(SESSION_NO_STORE);
  });

  it("marks a page response that rotates the sealed session cookie private and no-store", async () => {
    refresh.mockResolvedValue({
      accessToken: jwt({ sub: "u", profile_role: "member" }),
      refreshToken: "rt-2",
      expiresAt: nowSeconds() + 3600,
    });

    const response = await updateSession(
      sealedRequest("/member/dashboard", jwt({ sub: "u", profile_role: "member" }), nowSeconds() + 30),
    );

    expect(response.headers.get("location")).toBeNull();
    expect(response.cookies.get(SESSION_COOKIE_NAME)?.value).toBeTruthy();
    expect(response.headers.get("cache-control")).toBe(SESSION_NO_STORE);
  });

  it("leaves a page response alone when the session was not rotated", async () => {
    const response = await updateSession(sealedRequest("/member/dashboard", jwt({ sub: "u", profile_role: "member" })));

    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("cache-control")).toBeNull();
  });
});
