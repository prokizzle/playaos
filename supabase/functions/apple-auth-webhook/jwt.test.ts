import { afterEach, describe, expect, it, vi } from "vitest";

import { APPLE_ISSUER, base64UrlDecode, clearAppleJwksCache, fetchApplePublicKeys, verifyAppleJwt } from "./jwt";
import type { JwksKey } from "./types";

function b64url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlJson(value: unknown): string {
  return b64url(new TextEncoder().encode(JSON.stringify(value)));
}

async function generateTestKey(kid = "test-kid"): Promise<{ privateKey: CryptoKey; jwk: JwksKey }> {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const exported = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  return {
    privateKey: pair.privateKey,
    jwk: {
      kty: exported.kty!,
      kid,
      use: "sig",
      alg: "RS256",
      n: exported.n!,
      e: exported.e!,
    },
  };
}

async function signJwt(privateKey: CryptoKey, header: object, payload: object): Promise<string> {
  const headerB64 = b64urlJson(header);
  const payloadB64 = b64urlJson(payload);
  const data = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, data));
  return `${headerB64}.${payloadB64}.${b64url(signature)}`;
}

function validClaims(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: APPLE_ISSUER,
    aud: "com.example.service",
    iat: now - 10,
    exp: now + 3600,
    jti: "jti-1",
    events: JSON.stringify({ type: "consent-revoked", sub: "sub-1", event_time: now }),
    ...overrides,
  };
}

describe("base64UrlDecode", () => {
  it("decodes url-safe base64", () => {
    const bytes = base64UrlDecode(b64url(new TextEncoder().encode("hello")));
    expect(new TextDecoder().decode(bytes)).toBe("hello");
  });
});

describe("verifyAppleJwt", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearAppleJwksCache();
  });

  it("accepts a valid Apple-signed JWT for the expected audience", async () => {
    const { privateKey, jwk } = await generateTestKey();
    const token = await signJwt(privateKey, { alg: "RS256", kid: "test-kid" }, validClaims());

    const payload = await verifyAppleJwt(token, {
      expectedAud: "com.example.service",
      fetchKeys: async () => [jwk],
    });
    expect(payload.aud).toBe("com.example.service");
    expect(payload.iss).toBe(APPLE_ISSUER);
  });

  it("rejects an invalid audience", async () => {
    const { privateKey, jwk } = await generateTestKey();
    const token = await signJwt(privateKey, { alg: "RS256", kid: "test-kid" }, validClaims({ aud: "wrong" }));

    await expect(
      verifyAppleJwt(token, { expectedAud: "com.example.service", fetchKeys: async () => [jwk] }),
    ).rejects.toThrow(/audience/i);
  });

  it("rejects a tampered signature", async () => {
    const { privateKey, jwk } = await generateTestKey();
    const token = await signJwt(privateKey, { alg: "RS256", kid: "test-kid" }, validClaims());
    const [h, p] = token.split(".");
    const bad = `${h}.${p}.${b64url(new Uint8Array(256).fill(1))}`;

    await expect(
      verifyAppleJwt(bad, { expectedAud: "com.example.service", fetchKeys: async () => [jwk] }),
    ).rejects.toThrow(/signature/i);
  });

  it("rejects an expired token when exp is present", async () => {
    const { privateKey, jwk } = await generateTestKey();
    const now = 1_700_000_000;
    const token = await signJwt(
      privateKey,
      { alg: "RS256", kid: "test-kid" },
      validClaims({ iat: now - 3600, exp: now - 120 }),
    );

    await expect(
      verifyAppleJwt(token, {
        expectedAud: "com.example.service",
        fetchKeys: async () => [jwk],
        nowSeconds: now,
      }),
    ).rejects.toThrow(/expired/i);
  });

  it("accepts a token without exp when iat is recent", async () => {
    const { privateKey, jwk } = await generateTestKey();
    const now = 1_700_000_000;
    const claims = validClaims({ iat: now - 60 });
    delete (claims as { exp?: number }).exp;
    const token = await signJwt(privateKey, { alg: "RS256", kid: "test-kid" }, claims);

    await expect(
      verifyAppleJwt(token, {
        expectedAud: "com.example.service",
        fetchKeys: async () => [jwk],
        nowSeconds: now,
      }),
    ).resolves.toMatchObject({ iat: now - 60 });
  });

  it("rejects a token without exp when iat is too old", async () => {
    const { privateKey, jwk } = await generateTestKey();
    const now = 1_700_000_000;
    const claims = validClaims({ iat: now - 48 * 60 * 60 });
    delete (claims as { exp?: number }).exp;
    const token = await signJwt(privateKey, { alg: "RS256", kid: "test-kid" }, claims);

    await expect(
      verifyAppleJwt(token, {
        expectedAud: "com.example.service",
        fetchKeys: async () => [jwk],
        nowSeconds: now,
      }),
    ).rejects.toThrow(/too old/i);
  });

  it("rejects a token with implausibly future iat", async () => {
    const { privateKey, jwk } = await generateTestKey();
    const now = 1_700_000_000;
    const token = await signJwt(
      privateKey,
      { alg: "RS256", kid: "test-kid" },
      validClaims({ iat: now + 600, exp: now + 3600 }),
    );

    await expect(
      verifyAppleJwt(token, {
        expectedAud: "com.example.service",
        fetchKeys: async () => [jwk],
        nowSeconds: now,
      }),
    ).rejects.toThrow(/iat/i);
  });
});

describe("fetchApplePublicKeys force-refresh cooldown", () => {
  afterEach(() => {
    clearAppleJwksCache();
    vi.restoreAllMocks();
  });

  it("does not re-hit Apple within the force-refresh cooldown when keys are cached", async () => {
    const keyA: JwksKey = { kty: "RSA", kid: "a", use: "sig", alg: "RS256", n: "n", e: "AQAB" };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ keys: [keyA] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ keys: [keyA] }), { status: 200 }));

    await fetchApplePublicKeys(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const second = await fetchApplePublicKeys(fetchImpl, { forceRefresh: true });
    expect(second).toEqual([keyA]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    // Within cooldown: return cached keys without another network call.
    const third = await fetchApplePublicKeys(fetchImpl, { forceRefresh: true });
    expect(third).toEqual([keyA]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
