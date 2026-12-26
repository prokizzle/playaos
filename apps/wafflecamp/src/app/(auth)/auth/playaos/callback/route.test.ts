// @vitest-environment node
import { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { backend, exchangeCode, getProxyMemberProfile } = vi.hoisted(() => ({
  backend: { value: "playaos" },
  exchangeCode: vi.fn(),
  getProxyMemberProfile: vi.fn(),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backend.value }));
vi.mock("@/lib/playaos/oauth/token-endpoint", () => ({ exchangeCode }));
vi.mock("@/lib/playaos/proxy-member", () => ({ getProxyMemberProfile }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));

import {
  readSessionCookie,
  SESSION_COOKIE_NAME,
  sealTransaction,
  TRANSACTION_COOKIE_NAME,
} from "@/lib/playaos/oauth/session-cookie";

import { GET } from "./route";

const APP = "https://wafflecamp.com";
const ACCESS = `h.${Buffer.from(JSON.stringify({ sub: "user-1" })).toString("base64url")}.s`;
const SESSION = { accessToken: ACCESS, refreshToken: "rt", expiresAt: 1_900_000_000 };

function txCookie(overrides: Partial<{ state: string; next: string | null; createdAt: number }> = {}) {
  const sealed = sealTransaction({
    state: "state-1",
    codeVerifier: "verifier-1",
    next: null,
    createdAt: Math.floor(Date.now() / 1000),
    ...overrides,
  });
  return `${TRANSACTION_COOKIE_NAME}=${sealed}`;
}

function callback(query: string, cookies: string[] = [txCookie()]) {
  return GET(
    new NextRequest(`${APP}/auth/playaos/callback${query}`, {
      headers: cookies.length > 0 ? { cookie: cookies.join("; ") } : {},
    }),
  );
}

function expectTransactionCleared(response: Response & { cookies: { get(name: string): unknown } }) {
  expect(response.cookies.get(TRANSACTION_COOKIE_NAME)).toMatchObject({ value: "", maxAge: 0, path: "/auth/playaos" });
}

beforeEach(() => {
  backend.value = "playaos";
  exchangeCode.mockReset();
  getProxyMemberProfile.mockReset();
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL", "https://auth.playaos.test");
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID", "client-1");
  vi.stubEnv("PLAYAOS_CLIENT_SECRET", "secret-1");
  vi.stubEnv("PLAYAOS_OAUTH_REDIRECT_URI", `${APP}/auth/playaos/callback`);
  vi.stubEnv("PLAYAOS_SESSION_SECRET", "k".repeat(32));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /auth/playaos/callback", () => {
  it("is not served under the legacy backend", async () => {
    backend.value = "legacy";

    expect((await callback("?code=c&state=state-1")).status).toBe(404);
  });

  it("exchanges the code, seals the session and follows the transaction's next", async () => {
    exchangeCode.mockResolvedValue(SESSION);

    const response = await callback("?code=code-1&state=state-1", [txCookie({ next: "/member/shifts?week=2" })]);

    expect(exchangeCode).toHaveBeenCalledWith("code-1", "verifier-1");
    expect(response.headers.get("location")).toBe(`${APP}/member/shifts?week=2`);
    const session = response.cookies.get(SESSION_COOKIE_NAME);
    expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/" });
    expect(readSessionCookie([{ name: SESSION_COOKIE_NAME, value: session?.value ?? "" }])).toEqual(SESSION);
    expect(getProxyMemberProfile).not.toHaveBeenCalled();
    expectTransactionCleared(response);
  });

  it("prefers a valid auth_redirect cookie over next, and clears it", async () => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", "https://camp-list.example.com");
    exchangeCode.mockResolvedValue(SESSION);
    const redirect = `auth_redirect=${encodeURIComponent("https://camp-list.example.com/listings")}`;

    const response = await callback("?code=c&state=state-1", [txCookie({ next: "/member/dashboard" }), redirect]);

    expect(response.headers.get("location")).toBe("https://camp-list.example.com/listings");
    expect(response.cookies.get("auth_redirect")).toMatchObject({ value: "", maxAge: 0 });
  });

  it("ignores an auth_redirect cookie outside the allowlist", async () => {
    exchangeCode.mockResolvedValue(SESSION);
    const redirect = `auth_redirect=${encodeURIComponent("https://evil.example/")}`;

    const response = await callback("?code=c&state=state-1", [txCookie({ next: "/member/dashboard" }), redirect]);

    expect(response.headers.get("location")).toBe(`${APP}/member/dashboard`);
  });

  it("routes by the PlayaOS member when there is no next", async () => {
    exchangeCode.mockResolvedValue(SESSION);
    getProxyMemberProfile.mockResolvedValue({ role: "admin", status: "active" });

    const response = await callback("?code=c&state=state-1");

    expect(getProxyMemberProfile).toHaveBeenCalledWith(ACCESS);
    expect(response.headers.get("location")).toBe(`${APP}/admin/dashboard`);
  });

  it("falls back to the default destination when the member lookup fails", async () => {
    exchangeCode.mockResolvedValue(SESSION);
    getProxyMemberProfile.mockRejectedValue(new Error("api down"));

    const response = await callback("?code=c&state=state-1");

    expect(response.headers.get("location")).toBe(`${APP}/apply/status`);
    expect(response.cookies.get(SESSION_COOKIE_NAME)?.value).toBeTruthy();
  });

  it("rejects a mismatched state without contacting the token endpoint", async () => {
    const response = await callback("?code=c&state=forged");

    expect(exchangeCode).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe(`${APP}/login?error=auth_failed`);
    expect(response.cookies.get(SESSION_COOKIE_NAME)).toBeUndefined();
    // A request that cannot prove the state must not be able to cancel the real flow.
    expect(response.cookies.get(TRANSACTION_COOKIE_NAME)).toBeUndefined();
  });

  it("ignores a forged error callback without the matching state", async () => {
    const response = await callback("?error=access_denied&state=forged");

    expect(response.headers.get("location")).toBe(`${APP}/login?error=auth_failed`);
    expect(response.cookies.get(TRANSACTION_COOKIE_NAME)).toBeUndefined();
  });

  it("rejects a callback with no transaction cookie (login CSRF)", async () => {
    const response = await callback("?code=c&state=state-1", []);

    expect(exchangeCode).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe(`${APP}/login?error=auth_restart`);
  });

  it("rejects an expired transaction", async () => {
    const response = await callback("?code=c&state=state-1", [
      txCookie({ createdAt: Math.floor(Date.now() / 1000) - 601 }),
    ]);

    expect(exchangeCode).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe(`${APP}/login?error=auth_restart`);
  });

  it("shows the login page with a message when the user denies consent", async () => {
    const response = await callback("?error=access_denied&state=state-1");

    expect(exchangeCode).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe(`${APP}/login?error=access_denied`);
    expectTransactionCleared(response);
  });

  it("reports a failed code exchange as auth_failed", async () => {
    exchangeCode.mockRejectedValue(new Error("invalid_grant"));

    const response = await callback("?code=c&state=state-1");

    expect(response.headers.get("location")).toBe(`${APP}/login?error=auth_failed`);
    expect(response.cookies.get(SESSION_COOKIE_NAME)).toBeUndefined();
    expectTransactionCleared(response);
  });
});
