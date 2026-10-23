import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const { resolve, refresh } = vi.hoisted(() => ({ resolve: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/playaos/verify", async (original) => ({
  ...(await original<typeof import("./lib/playaos/verify")>()),
  resolveMemberClaims: resolve,
}));
vi.mock("@/lib/playaos/oauth", async (original) => ({
  ...(await original<typeof import("./lib/playaos/oauth")>()),
  refreshTokens: refresh,
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
import { middleware } from "./middleware";
import type { SessionPayload } from "./lib/playaos/session";
import { sessionCookieWrites, readSessionCookie } from "./lib/playaos/session-codec";

beforeEach(() => {
  vi.stubEnv("PLAYAOS_SESSION_SECRET", "brc-cookie-encryption-test-key-material-32chars");
  vi.stubEnv("PLAYAOS_ORG_ID", "brc-org");
  resolve.mockReset().mockResolvedValue({ profileId: "profile-id", orgId: "brc-org", role: "member" });
  refresh.mockReset();
});
afterEach(() => vi.unstubAllEnvs());
async function request(path: string, expired = false, overrides: Partial<SessionPayload> = {}) {
  const writes = await sessionCookieWrites(
    {
      accessToken: "old-access",
      refreshToken: "refresh",
      expiresAt: new Date(Date.now() + (expired ? -60000 : 3600000)).toISOString(),
      ...overrides,
    },
    [],
  );
  return new NextRequest(`https://brc.example.test${path}`, {
    headers: { cookie: [...writes.map((c) => `${c.name}=${encodeURIComponent(c.value)}`), "other=a%3Bb"].join("; ") },
  });
}
it("admits a current encrypted member session", async () => {
  const response = await middleware(await request("/member/profile"));
  expect(response.status).toBe(200);
  expect(resolve).toHaveBeenCalledWith("old-access");
});
it("denies an ordinary member the admin tree", async () => {
  const response = await middleware(await request("/admin"));
  expect(response.headers.get("location")).toBe("https://brc.example.test/admin-403");
});
it("retains a rotated member session when an admin route is denied", async () => {
  const rotated = {
    accessToken: "new-access",
    refreshToken: "new-refresh",
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  refresh.mockResolvedValue(rotated);
  const response = await middleware(await request("/admin", true));
  expect(response.headers.get("location")).toBe("https://brc.example.test/admin-403");
  expect(await readSessionCookie(response.cookies.getAll())).toEqual(rotated);
});
it("propagates rotated chunked cookies to the same request and the browser", async () => {
  const rotated = {
    accessToken: "new-access".repeat(500),
    refreshToken: "rotated-refresh",
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  refresh.mockResolvedValue(rotated);
  const response = await middleware(await request("/member/profile", true));
  expect(response.status).toBe(200);
  expect(refresh).toHaveBeenCalledWith("refresh");
  expect(resolve).toHaveBeenCalledWith(rotated.accessToken);
  const forwarded = new NextRequest("https://brc.example.test/member", {
    headers: { cookie: response.headers.get("x-middleware-request-cookie") ?? "" },
  });
  expect(forwarded.cookies.get("other")?.value).toBe("a;b");
  expect(await readSessionCookie(forwarded.cookies.getAll())).toEqual(rotated);
  expect(await readSessionCookie(response.cookies.getAll().filter((c) => c.maxAge !== 0))).toEqual(rotated);
});
it("returns retryable unavailable when refresh fails without redirecting or clearing cookies", async () => {
  refresh.mockRejectedValue(new Error("network unavailable"));
  const response = await middleware(await request("/member", true));
  expect(response.status).toBe(503);
  expect(response.headers.get("location")).toBeNull();
  expect(response.headers.get("retry-after")).toBe("5");
  expect(response.cookies.getAll()).toEqual([]);
});
it("does not call auth for public pages", async () => {
  expect((await middleware(new NextRequest("https://brc.example.test/"))).status).toBe(200);
  expect(resolve).not.toHaveBeenCalled();
});

it("keeps a valid cookie on a transient identity outage", async () => {
  const { IdentityUnavailableError } = await import("./lib/playaos/verify");
  resolve.mockRejectedValue(new IdentityUnavailableError(new Error("upstream")));
  const response = await middleware(await request("/member"));
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("location")).toBeNull();
  expect(response.cookies.getAll()).toEqual([]);
});
it("retains rotated cookies if identity lookup fails after refresh", async () => {
  const { IdentityUnavailableError } = await import("./lib/playaos/verify");
  const rotated = { accessToken: "fresh", refreshToken: "rotated", expiresAt: new Date(Date.now() + 60000).toISOString() };
  refresh.mockResolvedValue(rotated);
  resolve.mockRejectedValue(new IdentityUnavailableError(new Error("upstream")));
  const response = await middleware(await request("/member", true));
  expect(response.status).toBe(503);
  expect(await readSessionCookie(response.cookies.getAll())).toEqual(rotated);
});
it("redirects an explicitly rejected identity without a refresh token to sign-in", async () => {
  resolve.mockRejectedValue(Object.assign(new Error("Unauthorized"), { status: 401 }));
  const response = await middleware(await request("/member", false, { refreshToken: undefined }));
  expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/sign-in");
});

it.each([400, 401, 403])("redirects an expired session whose refresh is explicitly rejected (%s)", async (status) => {
  const { OAuthError } = await import("./lib/playaos/oauth");
  refresh.mockRejectedValue(new OAuthError(status, status === 400 ? "invalid_grant" : "unauthorized_client"));
  const response = await middleware(await request("/member", true));
  expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/sign-in");
});

function replacement(): SessionPayload {
  return { accessToken: "replacement", refreshToken: "rotated", expiresAt: new Date(Date.now() + 3600000).toISOString() };
}
it("refreshes within the safety margin before checking identity", async () => {
  const rotated = replacement();
  refresh.mockResolvedValue(rotated);
  const response = await middleware(await request("/member", false, { expiresAt: new Date(Date.now() + 30000).toISOString() }));
  expect(response.status).toBe(200);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(resolve).toHaveBeenCalledExactlyOnceWith("replacement");
  expect(await readSessionCookie(response.cookies.getAll())).toEqual(rotated);
});
it("admits a still-valid near-expiry token without a refresh token", async () => {
  const response = await middleware(await request("/member", false, {
    expiresAt: new Date(Date.now() + 30000).toISOString(), refreshToken: undefined,
  }));
  expect(response.status).toBe(200);
  expect(refresh).not.toHaveBeenCalled();
  expect(resolve).toHaveBeenCalledExactlyOnceWith("old-access");
});
it("recovers one identity 401 through refresh and forwards the replacement to the request and browser", async () => {
  const rotated = replacement();
  resolve.mockRejectedValueOnce(Object.assign(new Error("Expired upstream"), { status: 401 }));
  refresh.mockResolvedValue(rotated);
  const response = await middleware(await request("/member"));
  expect(response.status).toBe(200);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(resolve.mock.calls).toEqual([["old-access"], ["replacement"]]);
  const forwarded = new NextRequest("https://brc.example.test/member", {
    headers: { cookie: response.headers.get("x-middleware-request-cookie") ?? "" },
  });
  expect(await readSessionCookie(forwarded.cookies.getAll())).toEqual(rotated);
  expect(await readSessionCookie(response.cookies.getAll())).toEqual(rotated);
});
it("denies a replacement identity 401 without refreshing again", async () => {
  resolve.mockRejectedValue(Object.assign(new Error("Unauthorized"), { status: 401 }));
  refresh.mockResolvedValue(replacement());
  const response = await middleware(await request("/member"));
  expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/sign-in");
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(resolve).toHaveBeenCalledTimes(2);
});
it.each([403, 404])("never refreshes an identity %s refusal", async (status) => {
  resolve.mockRejectedValue(Object.assign(new Error("Refused"), { status }));
  const response = await middleware(await request("/member"));
  expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/sign-in");
  expect(refresh).not.toHaveBeenCalled();
});
it("retains rotated credentials if the identity retry becomes temporarily unavailable", async () => {
  const { IdentityUnavailableError } = await import("./lib/playaos/verify");
  const rotated = replacement();
  resolve.mockRejectedValueOnce(Object.assign(new Error("Expired upstream"), { status: 401 }))
    .mockRejectedValueOnce(new IdentityUnavailableError(new Error("upstream")));
  refresh.mockResolvedValue(rotated);
  const response = await middleware(await request("/member"));
  expect(response.status).toBe(503);
  expect(response.headers.get("retry-after")).toBe("5");
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(await readSessionCookie(response.cookies.getAll())).toEqual(rotated);
});
it("does not retry identity 401 after proactive refresh already happened", async () => {
  refresh.mockResolvedValue(replacement());
  resolve.mockRejectedValue(Object.assign(new Error("Unauthorized"), { status: 401 }));
  const response = await middleware(await request("/member", false, { expiresAt: new Date(Date.now() + 30000).toISOString() }));
  expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/sign-in");
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(resolve).toHaveBeenCalledTimes(1);
});

it("retains the replacement from a 401 recovery when a member cannot enter admin", async () => {
  const rotated = replacement();
  resolve.mockRejectedValueOnce(Object.assign(new Error("Expired upstream"), { status: 401 }));
  refresh.mockResolvedValue(rotated);
  const response = await middleware(await request("/admin"));
  expect(response.headers.get("location")).toBe("https://brc.example.test/admin-403");
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(await readSessionCookie(response.cookies.getAll())).toEqual(rotated);
});
