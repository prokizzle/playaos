// @vitest-environment node

import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  _clearSupabaseJwksCacheForTests,
  extractBearerToken,
  looksLikeSupabaseJwt,
  supabaseClaimsToOrgContext,
  verifySupabaseJwt,
} from "./supabase";

const SUPABASE_URL = "https://project.supabase.co";
const ISSUER = `${SUPABASE_URL}/auth/v1`;
const KID = "supabase-test-kid";
const USER_ID = "00000000-0000-4000-8000-000000000001";
const ORG_ID = "00000000-0000-4000-8000-000000000002";
const PROFILE_ID = "00000000-0000-4000-8000-000000000003";

type JoseKey = Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
let privateKey: JoseKey;
let publicJwk: object;
let rotatedPrivateKey: JoseKey;
let rotatedPublicJwk: object;

beforeAll(async () => {
  const kp = await generateKeyPair("ES256", { extractable: true });
  privateKey = kp.privateKey;
  publicJwk = { ...(await exportJWK(kp.publicKey)), kid: KID, alg: "ES256", use: "sig" };

  const rotated = await generateKeyPair("ES256", { extractable: true });
  rotatedPrivateKey = rotated.privateKey;
  rotatedPublicJwk = { ...(await exportJWK(rotated.publicKey)), kid: "supabase-rotated-kid", alg: "ES256", use: "sig" };
});

beforeEach(() => {
  _clearSupabaseJwksCacheForTests();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ keys: [publicJwk] }), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      }),
    ),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

async function signSupabaseToken(
  payload: object = {},
  options: { iss?: string; aud?: string; exp?: number; kid?: string; signingKey?: JoseKey } = {},
) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    role: "authenticated",
    email: "member@example.com",
    org_id: ORG_ID,
    profile_id: PROFILE_ID,
    profile_role: "member",
    client_id: "oauth-client-1",
    ...payload,
  })
    .setProtectedHeader({ alg: "ES256", kid: options.kid ?? KID })
    .setIssuer(options.iss ?? ISSUER)
    .setAudience(options.aud ?? "authenticated")
    .setSubject(USER_ID)
    .setIssuedAt(now)
    .setExpirationTime(options.exp ?? now + 300)
    .sign(options.signingKey ?? privateKey);
}

describe("extractBearerToken", () => {
  it("extracts bearer tokens and rejects other schemes", () => {
    expect(extractBearerToken("Bearer abc.def")).toBe("abc.def");
    expect(extractBearerToken("Bearer   abc.def  ")).toBe("abc.def");
    expect(extractBearerToken("bearer\tabc.def")).toBe("abc.def");
    expect(extractBearerToken("BEARER abc.def")).toBe("abc.def");
    expect(extractBearerToken("Basic abc")).toBeNull();
    expect(extractBearerToken("Bearer")).toBeNull();
    expect(extractBearerToken(null)).toBeNull();
  });
});

describe("looksLikeSupabaseJwt", () => {
  it("matches tokens with the configured Supabase issuer without verifying signatures", async () => {
    const token = await signSupabaseToken();

    expect(looksLikeSupabaseJwt(token)).toBe(true);
    expect(looksLikeSupabaseJwt(token, { supabaseUrl: "https://other-project.supabase.co" })).toBe(false);
  });

  it("rejects malformed tokens and missing Supabase config", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_URL", "");

    expect(looksLikeSupabaseJwt("not-a-jwt")).toBe(false);
    expect(looksLikeSupabaseJwt(await signSupabaseToken())).toBe(false);
  });
});

describe("verifySupabaseJwt", () => {
  it("verifies a Supabase JWT against the project JWKS and issuer", async () => {
    const token = await signSupabaseToken();

    const result = await verifySupabaseJwt(token);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.claims.sub).toBe(USER_ID);
      expect(result.claims.org_id).toBe(ORG_ID);
      expect(result.claims.profile_id).toBe(PROFILE_ID);
      expect(result.claims.profile_role).toBe("member");
      expect(result.claims.client_id).toBe("oauth-client-1");
    }
  });

  it("uses an explicit config when env vars are not present", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const token = await signSupabaseToken();

    const result = await verifySupabaseJwt(token, { supabaseUrl: SUPABASE_URL });

    expect(result.ok).toBe(true);
  });

  it("returns missing_config when no Supabase URL is configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_URL", "");

    const result = await verifySupabaseJwt("token");

    expect(result).toEqual({ ok: false, reason: "missing_config" });
  });

  it("rejects wrong audiences and issuers", async () => {
    const wrongAud = await signSupabaseToken({}, { aud: "other" });
    await expect(verifySupabaseJwt(wrongAud)).resolves.toEqual({ ok: false, reason: "wrong_aud" });
    await expect(verifySupabaseJwt(wrongAud, { supabaseUrl: SUPABASE_URL, expectedAud: "" })).resolves.toEqual({
      ok: false,
      reason: "wrong_aud",
    });

    const wrongIss = await signSupabaseToken({}, { iss: "https://attacker.example.com/auth/v1" });
    await expect(verifySupabaseJwt(wrongIss)).resolves.toEqual({ ok: false, reason: "wrong_iss" });
  });

  it("refreshes JWKS once when a token kid is missing from the cached keys", async () => {
    let keys = [publicJwk];
    const mockFetch = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ keys }), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        }),
      ),
    );
    vi.stubGlobal("fetch", mockFetch);

    await expect(verifySupabaseJwt(await signSupabaseToken())).resolves.toMatchObject({ ok: true });

    keys = [rotatedPublicJwk];
    const rotatedToken = await signSupabaseToken({}, { kid: "supabase-rotated-kid", signingKey: rotatedPrivateKey });

    await expect(verifySupabaseJwt(rotatedToken)).resolves.toMatchObject({ ok: true });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("serializes concurrent JWKS fetches for the same Supabase issuer", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ keys: [publicJwk] }), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", mockFetch);
    const token = await signSupabaseToken();

    const results = await Promise.all([verifySupabaseJwt(token), verifySupabaseJwt(token), verifySupabaseJwt(token)]);

    expect(results).toEqual([
      { ok: true, claims: expect.any(Object) },
      { ok: true, claims: expect.any(Object) },
      { ok: true, claims: expect.any(Object) },
    ]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("uses stale JWKS keys when refresh fails after the cache expires", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ keys: [publicJwk] }), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        }),
      )
      .mockResolvedValue(new Response("unavailable", { status: 503 }));
    vi.stubGlobal("fetch", mockFetch);

    const token = await signSupabaseToken({}, { exp: Math.floor(Date.now() / 1000) + 1_000 });
    await expect(verifySupabaseJwt(token)).resolves.toMatchObject({ ok: true });

    vi.setSystemTime(Date.now() + 6 * 60 * 1000);

    await expect(verifySupabaseJwt(token)).resolves.toMatchObject({ ok: true });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("distinguishes JWKS fetch failures from invalid signatures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("unavailable", { status: 503 })));

    const token = await signSupabaseToken();

    await expect(verifySupabaseJwt(token)).resolves.toEqual({ ok: false, reason: "jwks_unavailable" });
  });

  it("rejects expired or malformed tokens", async () => {
    const expired = await signSupabaseToken({}, { exp: Math.floor(Date.now() / 1000) - 60 });
    await expect(verifySupabaseJwt(expired)).resolves.toEqual({ ok: false, reason: "expired" });

    const malformed = await signSupabaseToken({ role: undefined });
    await expect(verifySupabaseJwt(malformed)).resolves.toEqual({ ok: false, reason: "malformed" });
  });
});

describe("supabaseClaimsToOrgContext", () => {
  it("extracts the org-scoped context injected by the Auth Hook", () => {
    const result = supabaseClaimsToOrgContext({
      sub: USER_ID,
      aud: "authenticated",
      iss: ISSUER,
      exp: 1,
      iat: 1,
      role: "authenticated",
      email: "member@example.com",
      org_id: ORG_ID,
      profile_id: PROFILE_ID,
      profile_role: "member",
      client_id: "oauth-client-1",
    });

    expect(result).toEqual({
      ok: true,
      context: {
        supabaseUserId: USER_ID,
        orgId: ORG_ID,
        profileId: PROFILE_ID,
        role: "member",
        email: "member@example.com",
        clientId: "oauth-client-1",
      },
    });
  });

  it("coerces non-string optional context claims to null", () => {
    const result = supabaseClaimsToOrgContext({
      sub: USER_ID,
      aud: "authenticated",
      iss: ISSUER,
      exp: 1,
      iat: 1,
      role: "authenticated",
      email: ["member@example.com"] as unknown as string,
      org_id: ORG_ID,
      profile_id: PROFILE_ID,
      profile_role: "member",
      client_id: { id: "oauth-client-1" } as unknown as string,
    });

    expect(result).toEqual({
      ok: true,
      context: {
        supabaseUserId: USER_ID,
        orgId: ORG_ID,
        profileId: PROFILE_ID,
        role: "member",
        email: null,
        clientId: null,
      },
    });
  });

  it("rejects tokens without org/profile claims", () => {
    expect(
      supabaseClaimsToOrgContext({
        sub: USER_ID,
        aud: "authenticated",
        iss: ISSUER,
        exp: 1,
        iat: 1,
        role: "authenticated",
      }),
    ).toEqual({ ok: false, reason: "missing_org_claims" });
  });

  it("rejects malformed UUID claims", () => {
    expect(
      supabaseClaimsToOrgContext({
        sub: USER_ID,
        aud: "authenticated",
        iss: ISSUER,
        exp: 1,
        iat: 1,
        role: "authenticated",
        org_id: "not-a-uuid",
        profile_id: PROFILE_ID,
        profile_role: "member",
      }),
    ).toEqual({ ok: false, reason: "malformed" });
  });
});
