import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequirePortalAuth, mockFindFirst } = vi.hoisted(() => ({
  mockRequirePortalAuth: vi.fn(),
  mockFindFirst: vi.fn(),
}));

vi.mock("./portal", () => ({
  requirePortalAuth: mockRequirePortalAuth,
}));

vi.mock("@playa-os/db/client", () => ({
  db: {
    query: {
      profiles: { findFirst: mockFindFirst },
    },
  },
}));

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { requireAdminContext, requireOrgContext } from "./context";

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

  it("returns the ctx for role=admin without hitting the DB", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "admin" });
    const result = await requireAdminContext();
    expect(result.role).toBe("admin");
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns the ctx for role=super_admin without hitting the DB", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "super_admin" });
    const result = await requireAdminContext();
    expect(result.role).toBe("super_admin");
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns the ctx for isDeveloper=true even with role=member", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [], isDeveloper: true });
    const result = await requireAdminContext();
    expect(result.role).toBe("member");
  });

  it("returns the ctx when adminRoles has non-empty entries", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: ["finance"], isDeveloper: false });
    const result = await requireAdminContext();
    expect(result.role).toBe("member");
  });

  it("rejects when adminRoles is ['' ] (legacy empty-string sentinel)", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [""], isDeveloper: false });
    await expect(requireAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects when adminRoles contains only unknown roles", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: ["bogus"], isDeveloper: false });
    await expect(requireAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects when adminRoles is empty and isDeveloper is false", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "member" });
    mockFindFirst.mockResolvedValueOnce({ adminRoles: [], isDeveloper: false });
    await expect(requireAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects when the profile lookup returns nothing", async () => {
    mockRequirePortalAuth.mockResolvedValueOnce({ ...BASE_CTX, role: "applicant" });
    mockFindFirst.mockResolvedValueOnce(undefined);
    await expect(requireAdminContext()).rejects.toBeInstanceOf(ForbiddenError);
  });
});
