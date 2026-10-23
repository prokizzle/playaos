import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const { exchange, verify } = vi.hoisted(() => ({ exchange: vi.fn(), verify: vi.fn() }));
vi.mock("@/lib/playaos/oauth", async (original) => ({
  ...(await original<typeof import("@/lib/playaos/oauth")>()),
  exchangeCode: exchange,
}));
vi.mock("@/lib/playaos/verify", async (original) => ({
  ...(await original<typeof import("@/lib/playaos/verify")>()),
  resolveMemberClaims: verify,
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
import { GET } from "./route";
import { sealTransaction, TRANSACTION_COOKIE, readSessionCookie } from "@/lib/playaos/session-codec";

beforeEach(() => {
  vi.stubEnv("PLAYAOS_SESSION_SECRET", "brc-encryption-key-material-32-characters");
  vi.stubEnv("PLAYAOS_ORG_ID", "brc-org");
  vi.stubEnv("PLAYAOS_OAUTH_REDIRECT_URI", "https://brc.example.test/auth/callback");
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID", "client");
  vi.stubEnv("PLAYAOS_CONFIDENTIAL_CLIENT_SECRET", "secret");
  exchange
    .mockReset()
    .mockResolvedValue({
      accessToken: "access",
      refreshToken: "refresh",
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    });
  verify.mockReset().mockResolvedValue({ profileId: "profile-id", orgId: "brc-org", role: "member" });
});
afterEach(() => vi.unstubAllEnvs());
async function request(state = "expected", next = "/member/profile") {
  const tx = await sealTransaction({ state: "expected", codeVerifier: "server-verifier", next, createdAt: Date.now() });
  return new NextRequest(`https://brc.example.test/auth/callback?code=code&state=${state}`, {
    headers: { cookie: `${TRANSACTION_COOKIE}=${tx}` },
  });
}
it("exchanges server-held PKCE and returns a member to their requested page", async () => {
  const response = await GET(await request());
  expect(exchange).toHaveBeenCalledWith("code", "server-verifier");
  expect(verify).toHaveBeenCalledWith("access");
  expect(response.headers.get("location")).toBe("https://brc.example.test/member/profile");
  expect(await readSessionCookie(response.cookies.getAll())).toMatchObject({
    accessToken: "access",
    refreshToken: "refresh",
  });
  expect(response.cookies.get(TRANSACTION_COOKIE)?.maxAge).toBe(0);
});
it("rejects missing or mismatched browser state before exchange", async () => {
  const response = await GET(await request("wrong"));
  expect(exchange).not.toHaveBeenCalled();
  expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/sign-in");
});
it("sends ordinary members away from an admin default without a redirect loop", async () => {
  const response = await GET(await request("expected", "/admin"));
  expect(response.headers.get("location")).toBe("https://brc.example.test/member");
});
it("rejects a callback on an unregistered host", async () => {
  const req = await request();
  const foreign = new NextRequest(req.url.replace("brc.example.test", "unregistered.example.test"), {
    headers: req.headers,
  });
  const response = await GET(foreign);
  expect(exchange).not.toHaveBeenCalled();
  expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/sign-in");
});
it("does not set a session for a non-member", async () => {
  verify.mockResolvedValue({ profileId: "applicant", orgId: "brc-org", role: "applicant" });
  const response = await GET(await request());
  expect(response.headers.get("location")).toBe("https://brc.example.test/admin-403");
  expect(await readSessionCookie(response.cookies.getAll())).toBeNull();
});

it("retains the exchanged session on a temporary identity outage without a sign-in bounce", async () => {
  const { IdentityUnavailableError } = await import("@/lib/playaos/verify");
  verify.mockRejectedValue(new IdentityUnavailableError(new Error("API unavailable")));
  const response = await GET(await request());
  expect(response.status).toBe(503);
  expect(response.headers.get("retry-after")).toBe("5");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("location")).toBeNull();
  expect(await readSessionCookie(response.cookies.getAll())).toMatchObject({ accessToken: "access", refreshToken: "refresh" });
  expect(response.cookies.get(TRANSACTION_COOKIE)?.maxAge).toBe(0);
  expect(await response.text()).toContain('href="/member"');
});
