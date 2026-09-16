import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthError, NotFoundError } from "./errors";
import { requireAuth, unwrapQuery } from "./helpers";

const { mockLooksLikeSupabaseJwt, mockSupabaseClaimsToOrgContext, mockVerifySupabaseJwt } = vi.hoisted(() => ({
  mockLooksLikeSupabaseJwt: vi.fn(),
  mockSupabaseClaimsToOrgContext: vi.fn(),
  mockVerifySupabaseJwt: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(),
}));

vi.mock("@playa-os/auth", () => ({
  extractBearerToken: (header: string | null | undefined) => {
    const match = header?.match(/^bearer\s+(.+)$/i);
    return match ? match[1].trim() : null;
  },
  looksLikeSupabaseJwt: mockLooksLikeSupabaseJwt,
  supabaseClaimsToOrgContext: mockSupabaseClaimsToOrgContext,
  verifySupabaseJwt: mockVerifySupabaseJwt,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: {
        findFirst: vi.fn(),
      },
    },
  },
}));

import { headers } from "next/headers";

import { dbAdmin } from "@playa-os/db/client";

function mockHeaders(values: Record<string, string | null>) {
  vi.mocked(headers).mockResolvedValue({
    get: (name: string) => values[name.toLowerCase()] ?? null,
  } as Awaited<ReturnType<typeof headers>>);
}

function mockVerifiedContext() {
  mockLooksLikeSupabaseJwt.mockReturnValue(true);
  mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: {} });
  mockSupabaseClaimsToOrgContext.mockReturnValue({
    ok: true,
    context: {
      orgId: "org-1",
      profileId: "profile-456",
      supabaseUserId: "supabase-user-123",
      role: "member",
      email: "test@example.com",
      clientId: null,
    },
  });
}

describe("requireAuth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns user { id, email, role, supabaseUserId } when Supabase context succeeds and profile found", async () => {
    mockVerifiedContext();
    mockHeaders({
      "x-playaos-auth-provider": "supabase",
      "x-playaos-org-id": "org-1",
      "x-playaos-profile-id": "profile-456",
      "x-playaos-supabase-user-id": "supabase-user-123",
      "x-playaos-supabase-token": "valid-token",
    });
    vi.mocked(dbAdmin.query.profiles.findFirst).mockResolvedValue({
      id: "profile-456",
      email: "test@example.com",
      role: "member",
      supabaseUserId: "supabase-user-123",
    } as Awaited<ReturnType<typeof dbAdmin.query.profiles.findFirst>>);

    const user = await requireAuth();

    expect(user).toEqual({
      id: "profile-456",
      email: "test@example.com",
      role: "member",
      supabaseUserId: "supabase-user-123",
    });
  });

  it("throws AuthError when no Supabase context is present", async () => {
    mockHeaders({});

    await expect(requireAuth()).rejects.toThrow(AuthError);
  });

  it("throws AuthError('Profile not found') when profile not found in DB", async () => {
    mockVerifiedContext();
    mockHeaders({
      "x-playaos-auth-provider": "supabase",
      "x-playaos-org-id": "org-1",
      "x-playaos-profile-id": "profile-456",
      "x-playaos-supabase-user-id": "supabase-user-123",
      "x-playaos-supabase-token": "valid-token",
    });
    vi.mocked(dbAdmin.query.profiles.findFirst).mockResolvedValue(undefined);

    await expect(requireAuth()).rejects.toThrow(AuthError);
    await expect(requireAuth()).rejects.toThrow("Profile not found");
  });

  it("throws AuthError when the profile is inactive", async () => {
    mockVerifiedContext();
    mockHeaders({
      "x-playaos-auth-provider": "supabase",
      "x-playaos-org-id": "org-1",
      "x-playaos-profile-id": "profile-456",
      "x-playaos-supabase-user-id": "supabase-user-123",
      "x-playaos-supabase-token": "valid-token",
    });
    vi.mocked(dbAdmin.query.profiles.findFirst).mockResolvedValue({
      id: "profile-456",
      email: "test@example.com",
      role: "member",
      status: "inactive",
      supabaseUserId: "supabase-user-123",
    } as Awaited<ReturnType<typeof dbAdmin.query.profiles.findFirst>>);

    await expect(requireAuth()).rejects.toThrow("This membership is no longer active");
  });

  it("rejects spoofed forwarded context that lacks a verified Supabase token", async () => {
    mockLooksLikeSupabaseJwt.mockReturnValue(false);
    mockHeaders({
      "x-playaos-auth-provider": "supabase",
      "x-playaos-org-id": "org-1",
      "x-playaos-profile-id": "profile-456",
      "x-playaos-supabase-user-id": "supabase-user-123",
      "x-playaos-supabase-token": "not-a-supabase-jwt",
    });

    await expect(requireAuth()).rejects.toThrow("Invalid Supabase auth context");
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
    expect(dbAdmin.query.profiles.findFirst).not.toHaveBeenCalled();
  });

  it("uses a verified bearer token when forwarded context is absent", async () => {
    mockVerifiedContext();
    mockHeaders({ authorization: "Bearer valid-token" });
    vi.mocked(dbAdmin.query.profiles.findFirst).mockResolvedValue({
      id: "profile-456",
      email: "test@example.com",
      role: "member",
      supabaseUserId: "supabase-user-123",
    } as Awaited<ReturnType<typeof dbAdmin.query.profiles.findFirst>>);

    const user = await requireAuth();

    expect(user.id).toBe("profile-456");
    expect(mockVerifySupabaseJwt).toHaveBeenCalledWith("valid-token");
  });
});

describe("unwrapQuery", () => {
  it("returns the value when present", () => {
    const obj = { id: "abc", name: "test" };
    expect(unwrapQuery(obj, "Resource")).toBe(obj);
  });

  it("throws NotFoundError when result is null", () => {
    expect(() => unwrapQuery(null, "Profile")).toThrow(NotFoundError);
    expect(() => unwrapQuery(null, "Profile")).toThrow("Profile");
  });

  it("throws NotFoundError when result is undefined", () => {
    expect(() => unwrapQuery(undefined, "Record")).toThrow(NotFoundError);
    expect(() => unwrapQuery(undefined, "Record")).toThrow("Record");
  });
});
