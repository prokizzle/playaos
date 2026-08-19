import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequirePortalAuth, mockFindFirst, mockOrgFindMany } = vi.hoisted(() => ({
  mockRequirePortalAuth: vi.fn(),
  mockFindFirst: vi.fn(),
  mockOrgFindMany: vi.fn(),
}));

vi.mock("./portal", () => ({
  requirePortalAuth: mockRequirePortalAuth,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: mockFindFirst },
      organizations: { findMany: mockOrgFindMany },
    },
  },
}));

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { getDefaultOrgId, requireAdminContext, requireFullAdminContext, requireOrgContext } from "./context";

const BASE_CTX = {
  orgId: "org-1",
  profileId: "profile-1",
  userId: "profile-1",
  supabaseUserId: "supabase-1",
  role: "member" as string | null,
  email: "test@example.com" as string | null,
  ability: {} as never,
  features: null,
};

describe("requireOrgContext", () => {
  beforeEach(() => {
    mockRequirePortalAuth.mockReset();
    mockFindFirst.mockReset();
  });

  it("delegates to requirePortalAuth and returns its result verbatim", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce(BASE_CTX);
    const result = await requireOrgContext();
    expect(result).toBe(BASE_CTX);
    expect(mockRequirePortalAuth).toHaveBeenCalledTimes(1);
  });
});

describe("requireAdminContext", () => {
  beforeEach(() => {
    mockRequirePortalAuth.mockReset();
    mockFindFirst.mockReset();
  });

  it("returns the ctx for role=admin when the profile is active", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "admin" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [], isDeveloper: false, status: "active" });
    const result = await requireAdminContext();
    expect(result.role).toBe("admin");
    expect(mockFindFirst).toHaveBeenCalledTimes(1);
  });

  it("returns the ctx for role=super_admin when the profile is approved", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "super_admin" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [], isDeveloper: false, status: "approved" });
    const result = await requireAdminContext();
    expect(result.role).toBe("super_admin");
    expect(mockFindFirst).toHaveBeenCalledTimes(1);
  });

  it("rejects role=admin when the profile is inactive", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "admin" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [], isDeveloper: false, status: "inactive" });
    await expect(requireAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects role=super_admin when the profile is still invite_sent", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "super_admin" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [], isDeveloper: false, status: "invite_sent" });
    await expect(requireAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("returns the ctx for isDeveloper=true even with role=member", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [], isDeveloper: true, status: "active" });
    const result = await requireAdminContext();
    expect(result.role).toBe("member");
  });

  it("rejects isDeveloper=true when profile is inactive", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [], isDeveloper: true, status: "inactive" });
    await expect(requireAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("returns the ctx when adminRoles has non-empty entries", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: ["finance"], isDeveloper: false, status: "active" });
    const result = await requireAdminContext();
    expect(result.role).toBe("member");
  });

  it("rejects adminRoles when profile is invite_sent", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: ["finance"], isDeveloper: false, status: "invite_sent" });
    await expect(requireAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects when adminRoles is ['' ] (legacy empty-string sentinel)", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [""], isDeveloper: false, status: "active" });
    await expect(requireAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects when adminRoles contains only unknown roles", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: ["bogus"], isDeveloper: false, status: "active" });
    await expect(requireAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects when adminRoles is empty and isDeveloper is false", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [], isDeveloper: false, status: "active" });
    await expect(requireAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects when the profile lookup returns nothing", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "applicant" });
    mockFindFirst.mockResolvedValueOnce(undefined);
    await expect(requireAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("requireFullAdminContext", () => {
  beforeEach(() => {
    mockRequirePortalAuth.mockReset();
    mockFindFirst.mockReset();
  });

  it("returns the ctx for role=admin", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "admin" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [], isDeveloper: false, status: "active" });
    const result = await requireFullAdminContext();
    expect(result.role).toBe("admin");
  });

  it("returns the ctx for role=super_admin", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "super_admin" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [], isDeveloper: false, status: "active" });
    const result = await requireFullAdminContext();
    expect(result.role).toBe("super_admin");
  });

  it("rejects scoped adminRoles with role=member", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: ["finance"], isDeveloper: false, status: "active" });
    await expect(requireFullAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects isDeveloper=true with role=member", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [], isDeveloper: true, status: "active" });
    await expect(requireFullAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });
});

/**
 * getDefaultOrgId backs public/unauthenticated paths (e.g. email logging) that still need an
 * org to attribute a row to. In a multi-tenant deployment, quietly picking one would attribute
 * another camp's data, so the ambiguous case must throw rather than guess.
 */
describe("getDefaultOrgId", () => {
  const originalDefaultOrgId = process.env.DEFAULT_ORG_ID;

  beforeEach(() => {
    mockOrgFindMany.mockReset();
    process.env.DEFAULT_ORG_ID = undefined;
    delete process.env.DEFAULT_ORG_ID;
  });

  afterEach(() => {
    if (originalDefaultOrgId === undefined) delete process.env.DEFAULT_ORG_ID;
    else process.env.DEFAULT_ORG_ID = originalDefaultOrgId;
  });

  it("prefers the configured DEFAULT_ORG_ID without querying", async () => {
    process.env.DEFAULT_ORG_ID = "org-from-env";

    await expect(getDefaultOrgId()).resolves.toBe("org-from-env");
    expect(mockOrgFindMany).not.toHaveBeenCalled();
  });

  it("falls back to the only organization when the env var is unset", async () => {
    mockOrgFindMany.mockResolvedValue([{ id: "org-only" }]);

    await expect(getDefaultOrgId()).resolves.toBe("org-only");
  });

  it("refuses to guess when more than one organization exists", async () => {
    mockOrgFindMany.mockResolvedValue([{ id: "org-1" }, { id: "org-2" }]);

    await expect(getDefaultOrgId()).rejects.toThrow("DEFAULT_ORG_ID is required when multiple organizations exist");
  });

  it("reports a missing seed rather than returning undefined", async () => {
    mockOrgFindMany.mockResolvedValue([]);

    await expect(getDefaultOrgId()).rejects.toThrow("No organization found — run seed first");
  });

  it("asks for two rows so a second organization is detectable", async () => {
    mockOrgFindMany.mockResolvedValue([{ id: "org-only" }]);

    await getDefaultOrgId();

    // limit: 1 would make the ambiguous case indistinguishable from the single-org case.
    expect(mockOrgFindMany).toHaveBeenCalledWith(expect.objectContaining({ limit: 2 }));
  });
});
