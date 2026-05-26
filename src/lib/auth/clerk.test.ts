import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQueryFindFirst, mockOrganizationsFindMany, mockDb } = vi.hoisted(() => {
  const mockQueryFindFirst = vi.fn();
  const mockOrganizationsFindMany = vi.fn();
  const mockDb = {
    query: {
      profiles: { findFirst: mockQueryFindFirst },
      organizations: { findMany: mockOrganizationsFindMany },
    },
  };
  return { mockQueryFindFirst, mockOrganizationsFindMany, mockDb };
});

vi.mock("@/lib/drizzle", () => ({ db: mockDb }));

vi.mock("./portal", () => ({
  requirePortalAuth: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-1",
    userId: "user-1",
    supabaseUserId: "supabase-1",
    clerkUserId: "",
    clerkOrgId: "",
    role: "member",
    email: "test@example.com",
  }),
}));

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { requireAdminContext, requireOrgContext } from "./clerk";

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
      supabaseUserId: "supabase-1",
      clerkUserId: "",
      clerkOrgId: "",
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
      supabaseUserId: "supabase-1",
      clerkUserId: "",
      clerkOrgId: "",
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
      supabaseUserId: "supabase-1",
      clerkUserId: "",
      clerkOrgId: "",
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
      supabaseUserId: "supabase-1",
      clerkUserId: "",
      clerkOrgId: "",
      role: "member",
      email: "finance@example.com",
      ability: {} as never,
    });
    mockQueryFindFirst.mockResolvedValueOnce({ adminRoles: ["finance"], isDeveloper: false });

    const result = await requireAdminContext();
    expect(result.userId).toBe("user-1");
  });

  it("throws ForbiddenError when adminRoles is the legacy empty-string sentinel", async () => {
    const { requirePortalAuth } = await import("./portal");
    vi.mocked(requirePortalAuth).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      supabaseUserId: "supabase-1",
      clerkUserId: "",
      clerkOrgId: "",
      role: "member",
      email: "member@example.com",
      ability: {} as never,
    });
    mockQueryFindFirst.mockResolvedValueOnce({ adminRoles: [""], isDeveloper: false });

    await expect(requireAdminContext()).rejects.toThrow(ForbiddenError);
  });

  it("throws ForbiddenError when adminRoles contains only unknown roles", async () => {
    const { requirePortalAuth } = await import("./portal");
    vi.mocked(requirePortalAuth).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      supabaseUserId: "supabase-1",
      clerkUserId: "",
      clerkOrgId: "",
      role: "member",
      email: "member@example.com",
      ability: {} as never,
    });
    mockQueryFindFirst.mockResolvedValueOnce({ adminRoles: ["bogus"], isDeveloper: false });

    await expect(requireAdminContext()).rejects.toThrow(ForbiddenError);
  });

  it("throws ForbiddenError for member without admin access", async () => {
    const { requirePortalAuth } = await import("./portal");
    vi.mocked(requirePortalAuth).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      supabaseUserId: "supabase-1",
      clerkUserId: "",
      clerkOrgId: "",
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
      supabaseUserId: "supabase-1",
      clerkUserId: "",
      clerkOrgId: "",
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
    vi.unstubAllEnvs();
  });

  it("returns DEFAULT_ORG_ID when configured", async () => {
    vi.stubEnv("DEFAULT_ORG_ID", "org-from-env");

    const { getDefaultOrgId } = await import("./clerk");
    const result = await getDefaultOrgId();
    expect(result).toBe("org-from-env");
    expect(mockOrganizationsFindMany).not.toHaveBeenCalled();
  });

  it("returns the only org id using a deterministic ordered lookup", async () => {
    mockOrganizationsFindMany.mockResolvedValueOnce([{ id: "org-default" }]);

    const { getDefaultOrgId } = await import("./clerk");
    const result = await getDefaultOrgId();

    expect(result).toBe("org-default");
    expect(mockOrganizationsFindMany).toHaveBeenCalledWith({
      columns: { id: true },
      orderBy: expect.any(Array),
      limit: 2,
    });
  });

  it("throws when multiple orgs exist and DEFAULT_ORG_ID is unset", async () => {
    mockOrganizationsFindMany.mockResolvedValueOnce([{ id: "org-1" }, { id: "org-2" }]);

    const { getDefaultOrgId } = await import("./clerk");
    await expect(getDefaultOrgId()).rejects.toThrow(/DEFAULT_ORG_ID is required/);
  });

  it("throws when no org exists", async () => {
    mockOrganizationsFindMany.mockResolvedValueOnce([]);

    const { getDefaultOrgId } = await import("./clerk");
    await expect(getDefaultOrgId()).rejects.toThrow(/No organization found/);
  });
});
