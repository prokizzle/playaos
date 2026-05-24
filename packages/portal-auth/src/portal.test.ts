import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockAuth,
  mockCurrentUser,
  mockHeaders,
  mockResolveOrgFromHost,
  mockProfilesFindFirst,
  mockOrgAbilitiesFindMany,
  mockUpdate,
  mockUpdateSet,
  mockUpdateWhere,
  mockInsert,
  mockInsertValues,
  mockBuildOrgAbility,
  mockIsPlainFeaturesObject,
  mockVerifySupabaseJwt,
  mockSupabaseClaimsToOrgContext,
} = vi.hoisted(() => {
  const mockUpdateWhere = vi.fn().mockResolvedValue(undefined);
  const mockUpdateSet = vi.fn().mockReturnValue({ where: mockUpdateWhere });
  const mockUpdate = vi.fn().mockReturnValue({ set: mockUpdateSet });
  const mockInsertValues = vi.fn().mockResolvedValue(undefined);
  const mockInsert = vi.fn().mockReturnValue({ values: mockInsertValues });
  return {
    mockAuth: vi.fn(),
    mockCurrentUser: vi.fn(),
    mockHeaders: vi.fn(),
    mockResolveOrgFromHost: vi.fn(),
    mockProfilesFindFirst: vi.fn(),
    mockOrgAbilitiesFindMany: vi.fn().mockResolvedValue([]),
    mockUpdate,
    mockUpdateSet,
    mockUpdateWhere,
    mockInsert,
    mockInsertValues,
    mockBuildOrgAbility: vi.fn().mockReturnValue({ rules: [] }),
    mockIsPlainFeaturesObject: vi.fn().mockReturnValue(false),
    mockVerifySupabaseJwt: vi.fn(),
    mockSupabaseClaimsToOrgContext: vi.fn(),
  };
});

vi.mock("@clerk/nextjs/server", () => ({
  auth: () => mockAuth(),
  currentUser: () => mockCurrentUser(),
}));

vi.mock("@playa-os/auth", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/auth")>("@playa-os/auth");
  return {
    ...actual,
    verifySupabaseJwt: (...args: unknown[]) => mockVerifySupabaseJwt(...args),
    supabaseClaimsToOrgContext: (...args: unknown[]) => mockSupabaseClaimsToOrgContext(...args),
  };
});

vi.mock("next/headers", () => ({ headers: () => mockHeaders() }));

vi.mock("./org-context", () => ({
  resolveOrgFromHost: (...args: unknown[]) => mockResolveOrgFromHost(...args),
}));

vi.mock("@playa-os/db/client", () => ({
  db: {
    query: {
      profiles: { findFirst: mockProfilesFindFirst },
      orgAbilities: { findMany: mockOrgAbilitiesFindMany },
    },
    update: mockUpdate,
    insert: mockInsert,
  },
}));

vi.mock("@playa-os/casl", () => ({
  buildOrgAbility: (...args: unknown[]) => mockBuildOrgAbility(...args),
  isPlainFeaturesObject: (...args: unknown[]) => mockIsPlainFeaturesObject(...args),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logInfo: vi.fn(),
}));

import { AuthError } from "@playa-os/portal-infra/errors/errors";

import { requirePortalAuth } from "./portal";

const ORG = {
  id: "org-1",
  slug: "waffles",
  name: "Waffles",
  features: null,
};

function jwtWithIssuer(issuer: string): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "ES256", typ: "JWT" })}.${encode({ iss: issuer })}.signature`;
}

beforeEach(() => {
  mockAuth.mockReset();
  mockCurrentUser.mockReset();
  mockHeaders.mockReset();
  mockResolveOrgFromHost.mockReset();
  mockProfilesFindFirst.mockReset();
  mockVerifySupabaseJwt.mockReset();
  mockSupabaseClaimsToOrgContext.mockReset();
  mockVerifySupabaseJwt.mockResolvedValue({ ok: false, reason: "invalid_signature" });
  mockUpdateWhere.mockClear();
  mockUpdateSet.mockClear();
  mockUpdate.mockClear();
  mockInsertValues.mockClear();
  mockInsert.mockClear();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("requirePortalAuth", () => {
  it("throws AuthError when no Clerk userId", async () => {
    mockAuth.mockResolvedValue({ userId: null });
    mockHeaders.mockResolvedValue(new Headers());
    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("throws AuthError when x-org-host header is missing", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-1" });
    mockHeaders.mockResolvedValue(new Headers());
    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("throws AuthError when org cannot be resolved from host", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "unknown.example.com" }));
    mockResolveOrgFromHost.mockResolvedValue(null);
    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("resolves org + profile via clerkUserId for the normal path", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockProfilesFindFirst.mockResolvedValueOnce({
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      clerkUserId: "clerk-1",
    });

    const result = await requirePortalAuth();

    expect(result.orgId).toBe("org-1");
    expect(result.profileId).toBe("profile-1");
    expect(result.clerkUserId).toBe("clerk-1");
    expect(result.role).toBe("member");
    expect(result.email).toBe("test@example.com");
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("resolves org + profile from verified Supabase claims", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        authorization: `Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`,
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockVerifySupabaseJwt.mockResolvedValue({
      ok: true,
      claims: {
        sub: "00000000-0000-4000-8000-000000000001",
        aud: "authenticated",
        iss: "https://project.supabase.co/auth/v1",
        exp: 1,
        iat: 1,
        role: "authenticated",
        org_id: "org-1",
        profile_id: "profile-1",
        profile_role: "member",
      },
    });
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        supabaseUserId: "00000000-0000-4000-8000-000000000001",
        orgId: "org-1",
        profileId: "profile-1",
        role: "member",
        email: "test@example.com",
        clientId: "oauth-client-1",
      },
    });
    mockProfilesFindFirst.mockResolvedValueOnce({
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      clerkUserId: null,
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
    });

    const result = await requirePortalAuth();

    expect(result.orgId).toBe("org-1");
    expect(result.profileId).toBe("profile-1");
    expect(result.supabaseUserId).toBe("00000000-0000-4000-8000-000000000001");
    expect(result.clerkUserId).toBe("");
    expect(mockVerifySupabaseJwt).toHaveBeenCalledTimes(1);
    expect(mockAuth).not.toHaveBeenCalled();
  });

  it("rejects Supabase claims for a different org host", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        authorization: `Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`,
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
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
        orgId: "other-org",
        profileId: "profile-1",
        role: "member",
        email: null,
        clientId: "oauth-client-1",
      },
    });

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
    expect(mockAuth).not.toHaveBeenCalled();
  });

  it("rejects invalid Supabase bearer tokens without falling back to Clerk auth", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        authorization: `Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`,
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockVerifySupabaseJwt.mockResolvedValue({ ok: false, reason: "expired" });

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
    expect(mockAuth).not.toHaveBeenCalled();
    expect(mockProfilesFindFirst).not.toHaveBeenCalled();
  });

  it("invite path: matches by email then backfills clerkUserId on the profile", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-2" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue(ORG);

    mockProfilesFindFirst
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ id: "profile-2", email: "invitee@example.com", role: "applicant", clerkUserId: null });

    mockCurrentUser.mockResolvedValue({
      emailAddresses: [{ emailAddress: "invitee@example.com" }],
      primaryEmailAddress: { emailAddress: "invitee@example.com" },
    });

    const result = await requirePortalAuth();

    expect(result.profileId).toBe("profile-2");
    expect(result.clerkUserId).toBe("clerk-2");
    expect(mockUpdateSet).toHaveBeenCalledWith({ clerkUserId: "clerk-2" });
  });

  it("auto-creates an applicant profile for a brand-new SSO user with no pre-existing record", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-3" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue(ORG);

    mockProfilesFindFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockResolvedValueOnce({
      id: "new-profile-id",
      email: "newuser@example.com",
      role: "applicant",
      clerkUserId: "clerk-3",
    });

    mockCurrentUser.mockResolvedValue({
      emailAddresses: [{ emailAddress: "newuser@example.com" }],
      primaryEmailAddress: { emailAddress: "newuser@example.com" },
      firstName: "New",
      lastName: "User",
    });

    const result = await requirePortalAuth();

    expect(mockInsert).toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        clerkUserId: "clerk-3",
        email: "newuser@example.com",
        orgId: "org-1",
        role: "applicant",
        status: "applicant",
      }),
    );
    expect(result.profileId).toBe("new-profile-id");
  });
});
