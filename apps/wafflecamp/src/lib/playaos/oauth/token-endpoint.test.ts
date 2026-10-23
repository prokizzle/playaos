// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { exchangeCode, refresh, revokeSession, TokenEndpointError } from "./token-endpoint";

const fetchMock = vi.fn();

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function sentForm(): URLSearchParams {
  const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
  return init.body as URLSearchParams;
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL", "https://auth.playaos.test");
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID", "client-1");
  vi.stubEnv("PLAYAOS_CLIENT_SECRET", "secret-1");
  vi.stubEnv("PLAYAOS_OAUTH_REDIRECT_URI", "https://wafflecamp.com/auth/playaos/callback");
  vi.useFakeTimers({ now: new Date("2026-10-07T12:00:00Z"), toFake: ["Date"] });
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("exchangeCode", () => {
  it("posts a form-encoded authorization_code grant with client_secret_post", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { access_token: "at", refresh_token: "rt", expires_in: 3600 }));

    const session = await exchangeCode("code-1", "verifier-1");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://auth.playaos.test/oauth/token",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "Content-Type": "application/x-www-form-urlencoded" }),
      }),
    );
    expect(Object.fromEntries(sentForm())).toEqual({
      grant_type: "authorization_code",
      code: "code-1",
      redirect_uri: "https://wafflecamp.com/auth/playaos/callback",
      code_verifier: "verifier-1",
      client_id: "client-1",
      client_secret: "secret-1",
    });
    expect(session).toEqual({
      accessToken: "at",
      refreshToken: "rt",
      expiresAt: Math.floor(Date.parse("2026-10-07T12:00:00Z") / 1000) + 3600,
    });
  });

  it("throws a TokenEndpointError carrying the OAuth error code", async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, { error: "invalid_grant" }));

    const error = await exchangeCode("code-1", "verifier-1").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TokenEndpointError);
    expect(error).toMatchObject({ status: 400, code: "invalid_grant" });
  });

  it("rejects a 200 without a refresh token", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { access_token: "at", expires_in: 3600 }));

    await expect(exchangeCode("code-1", "verifier-1")).rejects.toMatchObject({ code: "invalid_token_response" });
  });
});

describe("refresh", () => {
  it("posts a refresh_token grant and returns the rotated token", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { access_token: "at2", refresh_token: "rt2", expires_in: 60 }));

    const session = await refresh("rt1");

    expect(Object.fromEntries(sentForm())).toEqual({
      grant_type: "refresh_token",
      refresh_token: "rt1",
      client_id: "client-1",
      client_secret: "secret-1",
    });
    expect(session.refreshToken).toBe("rt2");
  });

  it("throws on a non-JSON error body", async () => {
    fetchMock.mockResolvedValue(new Response("bad gateway", { status: 502 }));

    await expect(refresh("rt1")).rejects.toMatchObject({ status: 502, code: null });
  });
});

describe("revokeSession", () => {
  it("calls logout?scope=local with the access token", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(revokeSession("at")).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://auth.playaos.test/oauth/logout?scope=local",
      expect.objectContaining({ method: "POST", headers: { Authorization: "Bearer at" } }),
    );
  });

  it("reports failure without throwing", async () => {
    fetchMock.mockRejectedValue(new Error("network"));

    await expect(revokeSession("at")).resolves.toBe(false);
  });
});
