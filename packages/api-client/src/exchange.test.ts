import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { exchangeCode } from "./exchange.js";

const VALID_PARAMS = {
  code: "code-123",
  codeVerifier: "verifier-abc",
  clientId: "pk_oauth_x",
  clientSecret: "sk_oauth_y",
  redirectUri: "https://camp.example.com/cb",
} as const;

describe("exchangeCode", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("happy path: returns idToken/expiresAt/refreshToken, POSTs to default base", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ idToken: "id-token-x", expiresAt: "2026-05-17T12:00:00Z", refreshToken: "rt-x" }), {
        status: 200,
      }),
    );

    const result = await exchangeCode(VALID_PARAMS);

    expect(result).toEqual({
      idToken: "id-token-x",
      expiresAt: "2026-05-17T12:00:00Z",
      refreshToken: "rt-x",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("https://auth.playaos.app/api/auth/v1/exchange");
    expect((init as RequestInit).method).toBe("POST");
    expect((init as RequestInit).headers).toEqual({ "content-type": "application/json" });
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      code: "code-123",
      code_verifier: "verifier-abc",
      client_id: "pk_oauth_x",
      client_secret: "sk_oauth_y",
      redirect_uri: "https://camp.example.com/cb",
    });
  });

  it("400 response with body.error → throws Error('Exchange failed: <code>')", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: "pkce_mismatch" }), { status: 400 }));

    await expect(exchangeCode(VALID_PARAMS)).rejects.toThrow("Exchange failed: pkce_mismatch");
  });

  it("custom authBaseUrl → fetch called against that base", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ idToken: "x", expiresAt: "t", refreshToken: "r" }), { status: 200 }),
    );

    await exchangeCode({ ...VALID_PARAMS, authBaseUrl: "https://staging.auth.example" });

    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("https://staging.auth.example/api/auth/v1/exchange");
  });

  it("network failure → propagates the rejection", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("network"));
    await expect(exchangeCode(VALID_PARAMS)).rejects.toThrow("network");
  });

  it("non-JSON response → throws 'Exchange failed: non-JSON response (<status>)'", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("Bad Gateway", { status: 502 }));
    await expect(exchangeCode(VALID_PARAMS)).rejects.toThrow("Exchange failed: non-JSON response (502)");
  });

  it("malformed success response → throws 'Exchange failed: malformed success response'", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));
    await expect(exchangeCode(VALID_PARAMS)).rejects.toThrow("Exchange failed: malformed success response");
  });

  it("public client (no clientSecret): omits client_secret from the body", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ idToken: "id-token-x", expiresAt: "2026-05-17T12:00:00Z" }), { status: 200 }),
    );

    const { clientSecret: _omit, ...publicParams } = VALID_PARAMS;
    await exchangeCode(publicParams);

    expect(JSON.parse((vi.mocked(fetch).mock.calls[0][1] as RequestInit).body as string)).toEqual({
      code: "code-123",
      code_verifier: "verifier-abc",
      client_id: "pk_oauth_x",
      redirect_uri: "https://camp.example.com/cb",
    });
  });

  it("public client: success without refreshToken resolves with refreshToken undefined", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ idToken: "id-token-x", expiresAt: "2026-05-17T12:00:00Z" }), { status: 200 }),
    );

    const { clientSecret: _omit, ...publicParams } = VALID_PARAMS;
    const result = await exchangeCode(publicParams);

    expect(result).toEqual({ idToken: "id-token-x", expiresAt: "2026-05-17T12:00:00Z" });
    expect(result.refreshToken).toBeUndefined();
  });

  it("confidential client: success missing refreshToken → throws", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ idToken: "id-token-x", expiresAt: "2026-05-17T12:00:00Z" }), { status: 200 }),
    );

    await expect(exchangeCode(VALID_PARAMS)).rejects.toThrow(
      "Exchange failed: confidential client response missing refreshToken",
    );
  });

  it("confidential client with empty-string secret: still sends client_secret", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ idToken: "x", expiresAt: "t", refreshToken: "r" }), { status: 200 }),
    );

    await exchangeCode({ ...VALID_PARAMS, clientSecret: "" });

    expect(JSON.parse((vi.mocked(fetch).mock.calls[0][1] as RequestInit).body as string)).toMatchObject({
      client_secret: "",
    });
  });
});
