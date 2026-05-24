import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockVerifyToken, mockValidateApiKey, profileFindFirst } = vi.hoisted(() => ({
  mockVerifyToken: vi.fn(),
  mockValidateApiKey: vi.fn(),
  profileFindFirst: vi.fn(),
}));
const { mockVerifySupabaseJwt, mockSupabaseClaimsToOrgContext } = vi.hoisted(() => ({
  mockVerifySupabaseJwt: vi.fn(),
  mockSupabaseClaimsToOrgContext: vi.fn(),
}));

vi.mock("@clerk/backend", () => ({
  verifyToken: mockVerifyToken,
}));

vi.mock("@playa-os/auth", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/auth")>("@playa-os/auth");
  return {
    ...actual,
    verifySupabaseJwt: mockVerifySupabaseJwt,
    supabaseClaimsToOrgContext: mockSupabaseClaimsToOrgContext,
  };
});

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return { ...actual, validateApiKey: mockValidateApiKey };
});

vi.mock("@playa-os/db/client", () => ({
  db: {
    query: {
      profiles: {
        findFirst: profileFindFirst,
      },
    },
  },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

import { type ApiKeyContext, InvalidApiKeyError } from "@playa-os/db";

import { apiError, apiSuccess, authenticateApiKeyRequest, getAuthenticatedUser } from "./auth";

function authRequest(value: string | null): NextRequest {
  return {
    headers: { get: (name: string) => (name.toLowerCase() === "authorization" ? value : null) },
  } as NextRequest;
}

function jwtWithIssuer(issuer: string): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "ES256", typ: "JWT" })}.${encode({ iss: issuer })}.signature`;
}

const apiCtx = (overrides: Partial<ApiKeyContext> = {}): ApiKeyContext => ({
  orgId: "org-1",
  scopes: ["members:read"],
  keyId: "key-1",
  plan: "camp",
  ...overrides,
});

describe("getAuthenticatedUser", () => {
  beforeEach(() => {
    mockVerifyToken.mockReset();
    mockVerifySupabaseJwt.mockReset();
    mockSupabaseClaimsToOrgContext.mockReset();
    profileFindFirst.mockReset();
    mockVerifySupabaseJwt.mockResolvedValue({ ok: false, reason: "invalid_signature" });
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns error when Authorization is missing", async () => {
    const r = await getAuthenticatedUser(authRequest(null));
    expect(r).toEqual({ user: null, error: "Missing or invalid authorization header" });
  });

  it("returns error when header is not Bearer", async () => {
    const r = await getAuthenticatedUser(authRequest("Basic x"));
    expect(r.error).toBe("Missing or invalid authorization header");
  });

  it("returns profile when token is valid", async () => {
    mockVerifyToken.mockResolvedValue({ sub: "clerk_u1" });
    profileFindFirst.mockResolvedValue({ id: "p1", clerkUserId: "clerk_u1", orgId: "org-1" });
    const r = await getAuthenticatedUser(authRequest("Bearer tok"));
    expect(r.error).toBeNull();
    expect(r.user).toMatchObject({ id: "p1" });
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });

  it("returns profile from a Supabase token with org context", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({
      ok: true,
      claims: {
        sub: "00000000-0000-4000-8000-000000000001",
        aud: "authenticated",
        iss: "https://project.supabase.co/auth/v1",
        exp: 1,
        iat: 1,
        role: "authenticated",
        org_id: "00000000-0000-4000-8000-000000000002",
        profile_id: "00000000-0000-4000-8000-000000000003",
        profile_role: "member",
      },
    });
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        supabaseUserId: "00000000-0000-4000-8000-000000000001",
        orgId: "00000000-0000-4000-8000-000000000002",
        profileId: "00000000-0000-4000-8000-000000000003",
        role: "member",
        email: "member@example.com",
        clientId: "oauth-client-1",
      },
    });
    profileFindFirst.mockResolvedValue({
      id: "00000000-0000-4000-8000-000000000003",
      orgId: "00000000-0000-4000-8000-000000000002",
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
    });

    const r = await getAuthenticatedUser(authRequest(`Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`));

    expect(r.error).toBeNull();
    expect(r.user).toMatchObject({ id: "00000000-0000-4000-8000-000000000003" });
    expect(mockVerifySupabaseJwt).toHaveBeenCalledTimes(1);
    expect(mockVerifyToken).not.toHaveBeenCalled();
    expect(profileFindFirst).toHaveBeenCalledTimes(1);
  });

  it("rejects Supabase tokens without org context", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({
      ok: true,
      claims: {
        sub: "00000000-0000-4000-8000-000000000001",
        aud: "authenticated",
        iss: "https://project.supabase.co/auth/v1",
        exp: 1,
        iat: 1,
        role: "authenticated",
      },
    });
    mockSupabaseClaimsToOrgContext.mockReturnValue({ ok: false, reason: "missing_org_claims" });

    const r = await getAuthenticatedUser(authRequest(`Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`));

    expect(r).toEqual({ user: null, error: "Invalid token: missing org context" });
    expect(mockVerifyToken).not.toHaveBeenCalled();
    expect(profileFindFirst).not.toHaveBeenCalled();
  });

  it("returns error when subject is missing", async () => {
    mockVerifyToken.mockResolvedValue({ sub: undefined });
    const r = await getAuthenticatedUser(authRequest("Bearer tok"));
    expect(r.error).toBe("Invalid token: no subject");
  });

  it("returns error when profile is not found", async () => {
    mockVerifyToken.mockResolvedValue({ sub: "clerk_u1" });
    profileFindFirst.mockResolvedValue(undefined);
    const r = await getAuthenticatedUser(authRequest("Bearer tok"));
    expect(r.error).toBe("Profile not found");
  });

  it("returns error when verification fails", async () => {
    mockVerifyToken.mockRejectedValue(new Error("expired"));
    const r = await getAuthenticatedUser(authRequest("Bearer tok"));
    expect(r.error).toBe("Invalid or expired token");
  });
});

describe("authenticateApiKeyRequest", () => {
  beforeEach(() => {
    mockValidateApiKey.mockReset();
  });

  it("returns 401 when Authorization is missing", async () => {
    const r = await authenticateApiKeyRequest(authRequest(null), "members:read");
    expect(r).toMatchObject({ status: 401, ctx: null });
  });

  it("returns ctx when scope matches", async () => {
    mockValidateApiKey.mockResolvedValue(apiCtx());
    const r = await authenticateApiKeyRequest(authRequest("Bearer pk_live_abc"), "members:read");
    expect(r.error).toBeNull();
    expect(r.ctx?.orgId).toBe("org-1");
  });

  it("returns 403 when scope is missing", async () => {
    mockValidateApiKey.mockResolvedValue(apiCtx({ scopes: ["org:read"] }));
    const r = await authenticateApiKeyRequest(authRequest("Bearer pk_live_abc"), "members:read");
    expect(r.status).toBe(403);
    expect(r.ctx).toBeNull();
  });

  it("returns 401 for InvalidApiKeyError", async () => {
    mockValidateApiKey.mockRejectedValue(new InvalidApiKeyError("bad key"));
    const r = await authenticateApiKeyRequest(authRequest("Bearer pk_live_x"), "members:read");
    expect(r.status).toBe(401);
    expect(r.error).toBe("bad key");
  });

  it("returns 500 for unexpected errors", async () => {
    mockValidateApiKey.mockRejectedValue(new Error("db"));
    const r = await authenticateApiKeyRequest(authRequest("Bearer pk_live_x"), "members:read");
    expect(r.status).toBe(500);
  });
});

describe("apiError / apiSuccess", () => {
  it("apiError builds JSON NextResponse", async () => {
    const res = apiError("nope", 422, { "x-trace": "1" });
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toEqual({ error: "nope" });
  });

  it("apiSuccess builds JSON NextResponse", async () => {
    const res = apiSuccess({ a: 1 }, 201);
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({ a: 1 });
  });
});
