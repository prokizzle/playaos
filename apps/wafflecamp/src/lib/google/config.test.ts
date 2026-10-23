import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  exchangeCodeForTokens,
  getGoogleAuthUrl,
  getGoogleOAuthConfig,
  refreshAccessToken,
  signState,
  verifyState,
} from "./config";
import type { GoogleAuthError } from "./errors";

describe("Google OAuth config", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://admin.wafflecamp.com");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns configured client values from environment", () => {
    expect(getGoogleOAuthConfig()).toEqual({
      clientId: "client-id",
      clientSecret: "client-secret",
      redirectUri: "https://admin.wafflecamp.com/api/auth/google/callback",
    });
  });

  it.each([
    ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_ID is required"],
    ["GOOGLE_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET is required"],
    ["NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_APP_URL is required"],
  ])("throws a clear error when %s is missing", (envName, message) => {
    vi.stubEnv(envName, "");

    expect(() => getGoogleOAuthConfig()).toThrow(message);
  });

  it("signs and verifies OAuth state with safe return URLs", () => {
    const token = signState({
      userId: "user-1",
      returnUrl: "/admin/settings/scheduling",
      requestedScopes: ["calendar", "contacts"],
    });

    expect(verifyState(token)).toEqual({
      userId: "user-1",
      returnUrl: "/admin/settings/scheduling",
      requestedScopes: ["calendar", "contacts"],
    });
  });

  it("rejects forged, malformed, and unsafe OAuth state values", () => {
    const token = signState({ userId: "user-1", returnUrl: "//evil.example", requestedScopes: "bad" as never });

    expect(verifyState(`${token}tampered`)).toBeNull();
    expect(verifyState("not-a-token")).toBeNull();
    expect(verifyState(token)).toEqual({
      userId: "user-1",
      returnUrl: "/admin/settings/scheduling",
      requestedScopes: [],
    });
  });

  it("builds Google auth URLs with scopes and optional granted-scope inclusion", () => {
    const url = new URL(getGoogleAuthUrl("state-1", ["scope-a", "scope-b"], { includeGrantedScopes: true }));

    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.pathname).toBe("/o/oauth2/v2/auth");
    expect(url.searchParams.get("client_id")).toBe("client-id");
    expect(url.searchParams.get("redirect_uri")).toBe("https://admin.wafflecamp.com/api/auth/google/callback");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("scope-a scope-b");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("state")).toBe("state-1");
    expect(url.searchParams.get("include_granted_scopes")).toBe("true");
  });

  it("exchanges authorization codes for tokens", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: "access", refresh_token: "refresh", expires_in: 3600, token_type: "Bearer" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(exchangeCodeForTokens("code-1", "https://override/callback")).resolves.toEqual({
      access_token: "access",
      refresh_token: "refresh",
      expires_in: 3600,
      token_type: "Bearer",
    });

    const body = fetchMock.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(fetchMock).toHaveBeenCalledWith(
      "https://oauth2.googleapis.com/token",
      expect.objectContaining({ method: "POST" }),
    );
    expect(body.get("code")).toBe("code-1");
    expect(body.get("redirect_uri")).toBe("https://override/callback");
    expect(body.get("grant_type")).toBe("authorization_code");
  });

  it("throws GoogleAuthError when token exchange fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, text: async () => "bad code" }));

    await expect(exchangeCodeForTokens("bad-code")).rejects.toMatchObject({
      name: "GoogleAuthError",
      code: "EXCHANGE_FAILED",
      cause: "bad code",
    } satisfies Partial<GoogleAuthError>);
  });

  it("refreshes access tokens and classifies invalid_grant failures", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "fresh", expires_in: 1800, token_type: "Bearer" }),
      })
      .mockResolvedValueOnce({ ok: false, text: async () => '{"error":"invalid_grant"}' });
    vi.stubGlobal("fetch", fetchMock);

    await expect(refreshAccessToken("refresh-token")).resolves.toMatchObject({ access_token: "fresh" });
    await expect(refreshAccessToken("revoked-token")).rejects.toMatchObject({ code: "INVALID_GRANT" });
  });
});
