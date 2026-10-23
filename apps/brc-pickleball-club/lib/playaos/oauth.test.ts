import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { exchangeCode, refreshTokens, revokeSession } from "./oauth";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL", "https://auth.example.test");
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID", "brc-client");
  vi.stubEnv("PLAYAOS_CONFIDENTIAL_CLIENT_SECRET", "private-secret");
  vi.stubEnv("PLAYAOS_OAUTH_REDIRECT_URI", "https://brc.example.test/auth/callback");
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ access_token: "access", refresh_token: "rotated", expires_in: 3600 })),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("exchanges a code with form-encoded PKCE and the fixed callback", async () => {
  const result = await exchangeCode("one-use-code", "verifier");
  const [url, init] = vi.mocked(fetch).mock.calls[0];
  expect(url).toBe("https://auth.example.test/oauth/token");
  expect(init?.body).toBeInstanceOf(URLSearchParams);
  expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
    grant_type: "authorization_code",
    code: "one-use-code",
    code_verifier: "verifier",
    redirect_uri: "https://brc.example.test/auth/callback",
    client_id: "brc-client",
    client_secret: "private-secret",
  });
  expect(init?.signal).toBeInstanceOf(AbortSignal);
  expect(init?.cache).toBe("no-store");
  expect(result.accessToken).toBe("access");
  expect(result.refreshToken).toBe("rotated");
});
it("refreshes via the current endpoint and retains the rotated token", async () => {
  const result = await refreshTokens("old-refresh");
  expect(result.refreshToken).toBe("rotated");
  expect(Object.fromEntries(vi.mocked(fetch).mock.calls[0][1]?.body as URLSearchParams)).toMatchObject({
    grant_type: "refresh_token",
    refresh_token: "old-refresh",
  });
});
it.each([
  { access_token: "access", expires_in: 3600 },
  { access_token: "access", refresh_token: "refresh", expires_in: 0 },
  { access_token: "", refresh_token: "refresh", expires_in: 3600 },
])("rejects malformed or unrefreshable confidential responses: %j", async (body) => {
  vi.mocked(fetch).mockResolvedValue(Response.json(body));
  await expect(exchangeCode("code", "verifier")).rejects.toThrow(/response/i);
});
it("reports only OAuth error code and status, never response secrets", async () => {
  vi.mocked(fetch).mockResolvedValue(
    Response.json({ error: "invalid_grant", error_description: "private-sensitive-response" }, { status: 400 }),
  );
  await expect(exchangeCode("code", "verifier")).rejects.toThrow("invalid_grant");
});
it("revokes locally through the auth facade", async () => {
  expect(await revokeSession("access")).toBe(true);
  expect(vi.mocked(fetch).mock.calls[0][0]).toBe("https://auth.example.test/oauth/logout?scope=local");
  expect(vi.mocked(fetch).mock.calls[0][1]?.headers).toEqual({ Authorization: "Bearer access" });
});
