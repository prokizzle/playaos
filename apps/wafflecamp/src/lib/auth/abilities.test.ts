import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetUser, mockGetProfileById, mockLogError } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockGetProfileById: vi.fn(),
  mockLogError: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({
    auth: { getUser: (...args: unknown[]) => mockGetUser(...args) },
  }),
}));

vi.mock("@/lib/queries", () => ({
  getProfileById: (...args: unknown[]) => mockGetProfileById(...args),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

import { defineAbilitiesFor, getAbility, getAdminRolesFromProfile, isSuperAdmin } from "./abilities";

describe("defineAbilitiesFor", () => {
  it("gives applicants no permissions", () => {
    const ability = defineAbilitiesFor("applicant", []);
    expect(ability.can("read", "Member")).toBe(false);
    expect(ability.can("manage", "Settings")).toBe(false);
  });

  it("gives members read access to own profile", () => {
    const ability = defineAbilitiesFor("member", []);
    expect(ability.can("read", "Member")).toBe(true);
    expect(ability.can("manage", "Member")).toBe(false);
  });

  it("gives admins read access to all subjects", () => {
    const ability = defineAbilitiesFor("admin", []);
    expect(ability.can("read", "Payment")).toBe(true);
    expect(ability.can("read", "Settings")).toBe(true);
    expect(ability.can("manage", "Payment")).toBe(false);
  });

  it("gives finance admins manage access to Payment, Budget, Scholarship", () => {
    const ability = defineAbilitiesFor("admin", ["finance"]);
    expect(ability.can("manage", "Payment")).toBe(true);
    expect(ability.can("manage", "Budget")).toBe(true);
    expect(ability.can("manage", "Scholarship")).toBe(true);
    expect(ability.can("manage", "Shift")).toBe(false);
    expect(ability.can("manage", "Settings")).toBe(false);
  });

  it("gives operations admins manage access to Shift, Inventory, Shelter", () => {
    const ability = defineAbilitiesFor("admin", ["operations"]);
    expect(ability.can("manage", "Shift")).toBe(true);
    expect(ability.can("manage", "Inventory")).toBe(true);
    expect(ability.can("manage", "Shelter")).toBe(true);
    expect(ability.can("manage", "Payment")).toBe(false);
  });

  it("gives membership admins manage access to Member, Application, Document, Email", () => {
    const ability = defineAbilitiesFor("admin", ["membership"]);
    expect(ability.can("manage", "Member")).toBe(true);
    expect(ability.can("manage", "Application")).toBe(true);
    expect(ability.can("manage", "Document")).toBe(true);
    expect(ability.can("manage", "Email")).toBe(true);
    expect(ability.can("manage", "Payment")).toBe(false);
  });

  it("gives scholarship admins manage access to Scholarship only", () => {
    const ability = defineAbilitiesFor("admin", ["scholarship"]);
    expect(ability.can("manage", "Scholarship")).toBe(true);
    expect(ability.can("manage", "Payment")).toBe(false);
  });

  it("gives super_admin manage access to all subjects", () => {
    const ability = defineAbilitiesFor("admin", ["super_admin"]);
    expect(ability.can("manage", "all")).toBe(true);
    expect(ability.can("manage", "Settings")).toBe(true);
    expect(ability.can("manage", "Payment")).toBe(true);
    expect(ability.can("manage", "Member")).toBe(true);
  });

  it("combines multiple admin roles", () => {
    const ability = defineAbilitiesFor("admin", ["finance", "operations"]);
    expect(ability.can("manage", "Payment")).toBe(true);
    expect(ability.can("manage", "Shift")).toBe(true);
    expect(ability.can("manage", "Member")).toBe(false);
    expect(ability.can("manage", "Settings")).toBe(false);
  });

  it("treats is_developer as super_admin equivalent", () => {
    const ability = defineAbilitiesFor("admin", [], true);
    expect(ability.can("manage", "all")).toBe(true);
  });

  it("non-admin role with admin_roles gets no manage permissions", () => {
    const ability = defineAbilitiesFor("member", ["finance"]);
    expect(ability.can("manage", "Payment")).toBe(false);
    expect(ability.can("read", "Member")).toBe(true);
  });
});

describe("getAdminRolesFromProfile", () => {
  it("returns empty array for null profile", () => {
    expect(getAdminRolesFromProfile(null)).toEqual([]);
  });

  it("filters out non-admin roles", () => {
    const result = getAdminRolesFromProfile({ admin_roles: ["finance", "unknown_role"] });
    expect(result).toEqual(["finance"]);
  });

  it("returns all valid admin roles", () => {
    const result = getAdminRolesFromProfile({ admin_roles: ["super_admin", "finance", "operations"] });
    expect(result).toEqual(["super_admin", "finance", "operations"]);
  });

  it("returns empty array when admin_roles is not an array", () => {
    expect(getAdminRolesFromProfile({ admin_roles: { not: "an-array" } as unknown })).toEqual([]);
    expect(getAdminRolesFromProfile({ admin_roles: "finance" as unknown })).toEqual([]);
  });
});

describe("isSuperAdmin", () => {
  it("returns true when super_admin in roles", () => {
    expect(isSuperAdmin(["super_admin"])).toBe(true);
  });

  it("returns true when isDeveloper is true", () => {
    expect(isSuperAdmin([], true)).toBe(true);
  });

  it("returns false otherwise", () => {
    expect(isSuperAdmin(["finance"])).toBe(false);
  });
});

describe("getAbility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns applicant ability when no user is authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    const ability = await getAbility();
    expect(ability.can("read", "Member")).toBe(false);
  });

  it("returns applicant ability when profile fetch errors", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    mockGetProfileById.mockResolvedValue({ data: null, error: { message: "not found" } });
    const ability = await getAbility();
    expect(ability.can("manage", "all")).toBe(false);
    expect(mockLogError).toHaveBeenCalled();
  });

  it("returns role-based ability for authenticated user", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    mockGetProfileById.mockResolvedValue({
      data: { role: "admin", admin_roles: ["super_admin"], is_developer: false },
      error: null,
    });
    const ability = await getAbility();
    expect(ability.can("manage", "all")).toBe(true);
  });

  it("falls back to applicant role when profile data is null with no error (line 94 ?? branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    mockGetProfileById.mockResolvedValue({ data: null, error: null });
    const ability = await getAbility();
    // null profile → profile?.role is undefined → "applicant" fallback → no manage perms
    expect(ability.can("manage", "all")).toBe(false);
  });
});
