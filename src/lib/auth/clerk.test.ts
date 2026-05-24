import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockAuth, mockQueryFindFirst, mockDb } = vi.hoisted(() => {
  const mockAuth = vi.fn();
  const mockQueryFindFirst = vi.fn();
  const mockDb = {
    query: {
      profiles: { findFirst: mockQueryFindFirst },
      organizations: { findFirst: vi.fn() },
    },
  };
  return { mockAuth, mockQueryFindFirst, mockDb };
});

vi.mock("@clerk/nextjs/server", () => ({
  auth: mockAuth,
}));

vi.mock("@/lib/drizzle", () => ({ db: mockDb }));

vi.mock("./portal", () => ({
  requirePortalAuth: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-1",
    userId: "user-1",
    clerkUserId: "clerk-1",
    clerkOrgId: "clerk-org-1",
    role: "member",
    email: "test@example.com",
  }),
}));

import { AuthError, ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { requireAdminContext, requireClerkAuth, requireOrgContext } from "./clerk";

describe("requireClerkAuth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns clerk user and org IDs when authenticated", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1", orgId: "clerk-org-1" });

    const result = await requireClerkAuth();
    expect(result).toEqual({ clerkUserId: "clerk-user-1", clerkOrgId: "clerk-org-1" });
  });

  it("throws AuthError when userId is null", async () => {
    mockAuth.mockResolvedValue({ userId: null, orgId: null });

    await expect(requireClerkAuth()).rejects.toThrow(AuthError);
  });

  it("defaults clerkOrgId to empty string when orgId is null", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1", orgId: null });

    const result = await requireClerkAuth();
    expect(result.clerkOrgId).toBe("");
  });
});

describe("requireOrgContext", () => {
  it("delegates to requirePortalAuth", async () => {
    const result = await requireOrgContext();
    expect(result.orgId).toBe("org-1");
    expect(result.userId).toBe("user-1");
  });
});

describe("requireAdminContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns context for admin role", async () => {
    const { requirePortalAuth } = await import("./portal");
    vi.mocked(requirePortalAuth).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      clerkUserId: "clerk-1",
      clerkOrgId: "clerk-org-1",
      role: "admin",
      email: "admin@example.com",
      ability: {} as never,
    });

    const result = await requireAdminContext();
    expect(result.role).toBe("admin");
  });

  it("returns context for super_admin role", async () => {
    const { requirePortalAuth } = await import("./portal");
    vi.mocked(requirePortalAuth).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      clerkUserId: "clerk-1",
      clerkOrgId: "clerk-org-1",
      role: "super_admin",
      email: "sa@example.com",
      ability: {} as never,
    });

    const result = await requireAdminContext();
    expect(result.role).toBe("super_admin");
  });

  it("returns context for member with isDeveloper flag", async () => {
    const { requirePortalAuth } = await import("./portal");
    vi.mocked(requirePortalAuth).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      clerkUserId: "clerk-1",
      clerkOrgId: "clerk-org-1",
      role: "member",
      email: "dev@example.com",
      ability: {} as never,
    });
    mockQueryFindFirst.mockResolvedValueOnce({ adminRoles: null, isDeveloper: true });

    const result = await requireAdminContext();
    expect(result.userId).toBe("user-1");
  });

  it("returns context for member with adminRoles", async () => {
    const { requirePortalAuth } = await import("./portal");
    vi.mocked(requirePortalAuth).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      clerkUserId: "clerk-1",
      clerkOrgId: "clerk-org-1",
      role: "member",
      email: "finance@example.com",
      ability: {} as never,
    });
    mockQueryFindFirst.mockResolvedValueOnce({ adminRoles: ["finance"], isDeveloper: false });

    const result = await requireAdminContext();
    expect(result.userId).toBe("user-1");
  });

  it("throws ForbiddenError for member without admin access", async () => {
    const { requirePortalAuth } = await import("./portal");
    vi.mocked(requirePortalAuth).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      clerkUserId: "clerk-1",
      clerkOrgId: "clerk-org-1",
      role: "member",
      email: "member@example.com",
      ability: {} as never,
    });
    mockQueryFindFirst.mockResolvedValueOnce({ adminRoles: null, isDeveloper: false });

    await expect(requireAdminContext()).rejects.toThrow(ForbiddenError);
  });

  it("throws ForbiddenError when profile has null adminRoles and isDeveloper", async () => {
    const { requirePortalAuth } = await import("./portal");
    vi.mocked(requirePortalAuth).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      clerkUserId: "clerk-1",
      clerkOrgId: "clerk-org-1",
      role: "member",
      email: "member@example.com",
      ability: {} as never,
    });
    mockQueryFindFirst.mockResolvedValueOnce({ adminRoles: null, isDeveloper: null });

    await expect(requireAdminContext()).rejects.toThrow(ForbiddenError);
  });
});

describe("getDefaultOrgId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns org id when org exists", async () => {
    mockDb.query.organizations.findFirst.mockResolvedValueOnce({ id: "org-default" });

    const { getDefaultOrgId } = await import("./clerk");
    const result = await getDefaultOrgId();
    expect(result).toBe("org-default");
  });

  it("throws when no org exists", async () => {
    mockDb.query.organizations.findFirst.mockResolvedValueOnce(null);

    const { getDefaultOrgId } = await import("./clerk");
    await expect(getDefaultOrgId()).rejects.toThrow(/No organization found/);
  });
});
