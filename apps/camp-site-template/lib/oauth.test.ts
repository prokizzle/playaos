import { afterEach, describe, expect, it, vi } from "vitest";

import type { AuthConfig } from "./config";
import { authorizeUrl, exchangeCode, expiresWithin, OAuthError, refreshTokens, revokeSession } from "./oauth";

const CONFIG: AuthConfig = {
  authUrl: "https://auth.example.test",
  clientId: "client-1",
  sessionSecret: "s".repeat(32),
  redirectUri: "https://camp.example.org/auth/callback",
};
const NOW = Date.parse("2031-08-01T00:00:00Z");

function mockFetch(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
function sentForm(fetchMock: ReturnType<typeof mockFetch>): Record<string, string> {
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  return Object.fromEntries(new URLSearchParams(String(init.body)));
}

afterEach(() => vi.unstubAllGlobals());

describe("authorizeUrl", () => {
  it("asks for a code with an S256 challenge and this site's callback", () => {
    const url = authorizeUrl(CONFIG, { state: "st", codeChallenge: "ch" });
    expect(url.origin + url.pathname).toBe("https://auth.example.test/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: "code",
      client_id: "client-1",
      redirect_uri: "https://camp.example.org/auth/callback",
      scope: "openid profile email",
      code_challenge: "ch",
      code_challenge_method: "S256",
      state: "st",
    });
  });
});

describe("token requests", () => {
  it("exchanges a code as a public client and computes the expiry", async () => {
    const fetchMock = mockFetch(200, { access_token: "at", expires_in: 3600 });
    expect(await exchangeCode(CONFIG, "code-1", "verifier-1", NOW)).toEqual({
      accessToken: "at",
      expiresAt: "2031-08-01T01:00:00.000Z",
    });
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe("https://auth.example.test/oauth/token");
    expect(sentForm(fetchMock)).toEqual({
      grant_type: "authorization_code",
      code: "code-1",
      code_verifier: "verifier-1",
      redirect_uri: "https://camp.example.org/auth/callback",
      client_id: "client-1",
    });
  });

  it("sends the client secret for a confidential client and keeps the refresh token", async () => {
    const fetchMock = mockFetch(200, { access_token: "at", refresh_token: "rt", expires_in: 60 });
    const tokens = await refreshTokens({ ...CONFIG, clientSecret: "shh" }, "rt-old", NOW);
    expect(tokens.refreshToken).toBe("rt");
    expect(sentForm(fetchMock)).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "rt-old",
      client_secret: "shh",
    });
  });

  it("surfaces the authorization server's error code", async () => {
    mockFetch(400, { error: "invalid_grant" });
    await expect(exchangeCode(CONFIG, "c", "v")).rejects.toEqual(new OAuthError(400, "invalid_grant"));
  });

  it("rejects a malformed success response", async () => {
    mockFetch(200, { accessToken: "camelCase is not the OAuth shape" });
    await expect(exchangeCode(CONFIG, "c", "v")).rejects.toMatchObject({ code: "invalid_token_response" });
  });
});

describe("revokeSession", () => {
  it("is best effort", async () => {
    mockFetch(200, { ok: true });
    expect(await revokeSession(CONFIG, "at")).toBe(true);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("offline"))),
    );
    expect(await revokeSession(CONFIG, "at")).toBe(false);
  });
});

describe("expiresWithin", () => {
  it("compares the expiry against now plus the margin", () => {
    const tokens = { accessToken: "a", expiresAt: "2031-08-01T00:01:00.000Z" };
    expect(expiresWithin(tokens, 30_000, NOW)).toBe(false);
    expect(expiresWithin(tokens, 60_000, NOW)).toBe(true);
    expect(expiresWithin({ accessToken: "a", expiresAt: "garbage" }, 0, NOW)).toBe(true);
  });
});
