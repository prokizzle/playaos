import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockVerifyToken, mockValidateApiKey, profileFindFirst } = vi.hoisted(() => ({
  mockVerifyToken: vi.fn(),
  mockValidateApiKey: vi.fn(),
  profileFindFirst: vi.fn(),
}));

vi.mock("@clerk/backend", () => ({
  verifyToken: mockVerifyToken,
}));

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
    profileFindFirst.mockReset();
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
