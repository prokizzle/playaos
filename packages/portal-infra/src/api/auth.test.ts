import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockValidateApiKey, profileFindFirst, mockIsAccountDeletionPending } = vi.hoisted(() => ({
  mockValidateApiKey: vi.fn(),
  mockIsAccountDeletionPending: vi.fn(),
  profileFindFirst: vi.fn(),
}));
const { mockVerifySupabaseJwt, mockSupabaseClaimsToOrgContext } = vi.hoisted(() => ({
  mockVerifySupabaseJwt: vi.fn(),
  mockSupabaseClaimsToOrgContext: vi.fn(),
}));

vi.mock("@playa-os/auth", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/auth")>("@playa-os/auth");
  return {
    ...actual,
    extractBearerToken: (value: string | null) => {
      if (!value?.startsWith("Bearer ")) return null;
      return value.slice("Bearer ".length).trim() || null;
    },
    looksLikeSupabaseJwt: (token: string) => token.split(".").length === 3,
    verifySupabaseJwt: mockVerifySupabaseJwt,
    supabaseClaimsToOrgContext: mockSupabaseClaimsToOrgContext,
  };
});

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return { ...actual, validateApiKey: mockValidateApiKey, isAccountDeletionPending: mockIsAccountDeletionPending };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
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

function authRequest(value: string | null, headers: Record<string, string> = {}): NextRequest {
  return {
    headers: {
      get: (name: string) => {
        const normalized = name.toLowerCase();
        if (normalized === "authorization") return value;
        return headers[normalized] ?? null;
      },
    },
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
  rateLimitPerMinute: null,
  ...overrides,
});

describe("getAuthenticatedUser", () => {
  it("rejects a pending or completed global deletion before looking up a profile", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: { sub: "00000000-0000-4000-8000-000000000001" } });
    mockIsAccountDeletionPending.mockResolvedValue(true);
    const result = await getAuthenticatedUser(
      authRequest(`Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`),
    );
    expect(result).toMatchObject({ user: null, status: 401, error: "Account deletion is pending or completed" });
    expect(profileFindFirst).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    mockIsAccountDeletionPending.mockReset().mockResolvedValue(false);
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
    expect(r).toEqual({ user: null, error: "Missing or invalid authorization header", status: 401 });
  });

  it("returns error when header is not Bearer", async () => {
    const r = await getAuthenticatedUser(authRequest("Basic x"));
    expect(r.error).toBe("Missing or invalid authorization header");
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

    const r = await getAuthenticatedUser(
      authRequest(`Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`, {
        "x-org-id": "00000000-0000-4000-8000-000000000002",
      }),
    );

    expect(r.error).toBeNull();
    expect(r.user).toMatchObject({ id: "00000000-0000-4000-8000-000000000003" });
    expect(mockVerifySupabaseJwt).toHaveBeenCalledTimes(1);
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

    expect(r).toEqual({ user: null, error: "Invalid token: missing org context", status: 401 });
    expect(profileFindFirst).not.toHaveBeenCalled();
  });

  it("requires an explicit org context header", async () => {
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
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        supabaseUserId: "00000000-0000-4000-8000-000000000001",
        orgId: "00000000-0000-4000-8000-000000000002",
        profileId: "00000000-0000-4000-8000-000000000003",
        role: "member",
        email: "member@example.com",
        clientId: null,
      },
    });

    const r = await getAuthenticatedUser(authRequest(`Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`));

    expect(r).toEqual({ user: null, error: "Org context required", status: 400 });
    expect(profileFindFirst).not.toHaveBeenCalled();
  });

  it("rejects requests when the explicit org context does not match the token", async () => {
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
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        supabaseUserId: "00000000-0000-4000-8000-000000000001",
        orgId: "00000000-0000-4000-8000-000000000002",
        profileId: "00000000-0000-4000-8000-000000000003",
        role: "member",
        email: "member@example.com",
        clientId: null,
      },
    });

    const r = await getAuthenticatedUser(
      authRequest(`Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`, {
        "x-org-id": "00000000-0000-4000-8000-000000000999",
      }),
    );

    expect(r).toEqual({ user: null, error: "Invalid org context", status: 401 });
    expect(profileFindFirst).not.toHaveBeenCalled();
  });

  it("prefers middleware-forwarded org context over mobile org header", async () => {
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
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        supabaseUserId: "00000000-0000-4000-8000-000000000001",
        orgId: "00000000-0000-4000-8000-000000000002",
        profileId: "00000000-0000-4000-8000-000000000003",
        role: "member",
        email: "member@example.com",
        clientId: null,
      },
    });
    profileFindFirst.mockResolvedValue({
      id: "00000000-0000-4000-8000-000000000003",
      orgId: "00000000-0000-4000-8000-000000000002",
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
    });

    const r = await getAuthenticatedUser(
      authRequest(`Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`, {
        "x-org-id": "00000000-0000-4000-8000-000000000999",
        "x-playaos-org-id": "00000000-0000-4000-8000-000000000002",
      }),
    );

    expect(r.error).toBeNull();
    expect(profileFindFirst).toHaveBeenCalledTimes(1);
  });

  it("returns error when token verification fails", async () => {
    const r = await getAuthenticatedUser(authRequest(`Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`));
    expect(r.error).toBe("Invalid or expired token");
  });

  it("rejects non-Supabase bearer tokens before verification", async () => {
    const r = await getAuthenticatedUser(authRequest("Bearer tok"));

    expect(r.error).toBe("Invalid or expired token");
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });

  it("returns error when profile is not found", async () => {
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
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        supabaseUserId: "00000000-0000-4000-8000-000000000001",
        orgId: "00000000-0000-4000-8000-000000000002",
        profileId: "00000000-0000-4000-8000-000000000003",
        role: "member",
        email: "member@example.com",
        clientId: null,
      },
    });
    profileFindFirst.mockResolvedValue(undefined);
    const r = await getAuthenticatedUser(
      authRequest(`Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`, {
        "x-playaos-org-id": "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(r.error).toBe("Profile not found");
    expect(r.status).toBe(401);
  });

  it("returns error when profile is inactive", async () => {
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
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        supabaseUserId: "00000000-0000-4000-8000-000000000001",
        orgId: "00000000-0000-4000-8000-000000000002",
        profileId: "00000000-0000-4000-8000-000000000003",
        role: "member",
        email: "member@example.com",
        clientId: null,
      },
    });
    profileFindFirst.mockResolvedValue({
      id: "00000000-0000-4000-8000-000000000003",
      orgId: "00000000-0000-4000-8000-000000000002",
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
      status: "inactive",
    });
    const r = await getAuthenticatedUser(
      authRequest(`Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`, {
        "x-playaos-org-id": "00000000-0000-4000-8000-000000000002",
      }),
    );
    expect(r.error).toBe("This membership is no longer active");
    expect(r.status).toBe(401);
  });
});

describe("authenticateApiKeyRequest", () => {
  beforeEach(() => {
    mockIsAccountDeletionPending.mockReset().mockResolvedValue(false);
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
