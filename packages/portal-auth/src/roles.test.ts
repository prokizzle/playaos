import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireOrgContext, mockFindFirst } = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockFindFirst: vi.fn(),
}));

vi.mock("./context", () => ({
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: mockFindFirst },
    },
  },
}));

import { hasAdminRole, normalizeAdminRoles, profileHasAdminRole, profileHasExplicitAdminRole } from "./roles";

describe("hasAdminRole", () => {
  beforeEach(() => {
    mockRequireOrgContext.mockReset();
    mockFindFirst.mockReset();
  });

  it("checks admin sub-roles by profile id for Supabase-authenticated contexts", async () => {
    mockRequireOrgContext.mockResolvedValue({
      orgId: "org-1",
      profileId: "profile-1",
      userId: "profile-1",
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
      role: "member",
    });
    mockFindFirst.mockResolvedValue({
      role: "member",
      adminRoles: ["finance"],
      isDeveloper: false,
    });

    await expect(hasAdminRole("finance")).resolves.toBe(true);
    expect(mockFindFirst).toHaveBeenCalledTimes(1);
  });
});

describe("normalizeAdminRoles", () => {
  it("returns an empty array for non-array input", () => {
    expect(normalizeAdminRoles(null)).toEqual([]);
    expect(normalizeAdminRoles(undefined)).toEqual([]);
    expect(normalizeAdminRoles("finance")).toEqual([]);
  });

  it("drops unknown entries and keeps only recognized admin roles", () => {
    expect(normalizeAdminRoles(["finance", "made_up", "operations"])).toEqual(["finance", "operations"]);
  });

  it("returns an empty array when every entry is unknown", () => {
    expect(normalizeAdminRoles(["made_up", "also_bogus"])).toEqual([]);
  });

  it("trims whitespace before matching known roles", () => {
    expect(normalizeAdminRoles([" finance "])).toEqual(["finance"]);
  });

  it("filters out non-string entries", () => {
    expect(normalizeAdminRoles([1, null, "membership", {}])).toEqual(["membership"]);
  });
});

describe("profileHasAdminRole", () => {
  it("passes super_admin regardless of adminRoles", () => {
    expect(profileHasAdminRole({ role: "super_admin", adminRoles: ["made_up"] }, "finance")).toBe(true);
  });

  it("passes a developer profile regardless of role or adminRoles", () => {
    expect(profileHasAdminRole({ role: "member", adminRoles: [], isDeveloper: true }, "finance")).toBe(true);
  });

  it("falls back to the base admin role when adminRoles has only unknown entries", () => {
    // The scenario PLA-509 asks to cover: an admin whose adminRoles array contains no
    // recognized sub-role still gets admin-portal access via their base role.
    expect(profileHasAdminRole({ role: "admin", adminRoles: ["made_up", "also_bogus"] }, "finance")).toBe(true);
  });

  it("denies a plain member when adminRoles has only unknown entries", () => {
    expect(profileHasAdminRole({ role: "member", adminRoles: ["made_up"] }, "finance")).toBe(false);
  });

  it("requires the specific sub-role once adminRoles has any recognized entry", () => {
    expect(profileHasAdminRole({ role: "admin", adminRoles: ["operations"] }, "finance")).toBe(false);
    expect(profileHasAdminRole({ role: "admin", adminRoles: ["operations"] }, "operations")).toBe(true);
  });
});

describe("profileHasExplicitAdminRole", () => {
  it("passes super_admin and developer profiles unconditionally", () => {
    expect(profileHasExplicitAdminRole({ role: "super_admin", adminRoles: [] }, "finance")).toBe(true);
    expect(profileHasExplicitAdminRole({ role: "member", adminRoles: [], isDeveloper: true }, "finance")).toBe(true);
  });

  it("denies a plain admin with no explicit sub-role, unlike profileHasAdminRole's fallback", () => {
    expect(profileHasExplicitAdminRole({ role: "admin", adminRoles: [] }, "finance")).toBe(false);
  });

  it("denies a plain admin whose adminRoles has only unknown entries", () => {
    expect(profileHasExplicitAdminRole({ role: "admin", adminRoles: ["made_up"] }, "finance")).toBe(false);
  });

  it("passes when the specific sub-role is present", () => {
    expect(profileHasExplicitAdminRole({ role: "admin", adminRoles: ["finance"] }, "finance")).toBe(true);
  });
});
