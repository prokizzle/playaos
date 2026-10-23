import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

import { ADMIN_ROLES } from "./abilities";
import {
  getAdminRoles,
  hasAdminPortalAccess,
  hasAdminRole,
  profileHasAdminPortalAccess,
  requireFinanceRole,
} from "./roles";

const mockCurrentMember = vi.hoisted(() => vi.fn());
vi.mock("@/lib/playaos/current-member", () => ({ getCurrentMember: mockCurrentMember }));

// Mock Supabase client
const mockGetUser = vi.fn();
const mockSingle = vi.fn();
const mockEq = vi.fn(() => ({ single: mockSingle }));
const mockSelect = vi.fn(() => ({ eq: mockEq }));
const mockFrom = vi.fn(() => ({ select: mockSelect }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: mockFrom,
    }),
  ),
}));

function mockAuthenticatedUser(id = "user-123") {
  mockGetUser.mockResolvedValue({ data: { user: { id } } });
}

function mockUnauthenticatedUser() {
  mockGetUser.mockResolvedValue({ data: { user: null } });
}

function mockProfile(profile: { role: string; admin_roles: string[] | null; is_developer?: boolean } | null) {
  mockSingle.mockResolvedValue({ data: profile });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ADMIN_ROLES", () => {
  it("contains exactly the 5 expected roles", () => {
    expect(ADMIN_ROLES).toEqual(["super_admin", "finance", "operations", "membership", "scholarship"]);
    expect(ADMIN_ROLES).toHaveLength(5);
  });
});

describe("profileHasAdminPortalAccess", () => {
  it("returns false for null or undefined profile", () => {
    expect(profileHasAdminPortalAccess(null)).toBe(false);
    expect(profileHasAdminPortalAccess(undefined)).toBe(false);
  });

  it("returns true when is_developer is true", () => {
    expect(profileHasAdminPortalAccess({ role: "member", admin_roles: [], is_developer: true })).toBe(true);
  });

  it("returns true when role is admin-level", () => {
    expect(profileHasAdminPortalAccess({ role: "admin", admin_roles: null })).toBe(true);
    expect(profileHasAdminPortalAccess({ role: "super_admin", admin_roles: null })).toBe(true);
  });

  it("returns true when admin_roles contains at least one role", () => {
    expect(profileHasAdminPortalAccess({ role: "member", admin_roles: ["finance"], is_developer: false })).toBe(true);
  });

  it("returns false for member with empty admin_roles and not developer", () => {
    expect(profileHasAdminPortalAccess({ role: "member", admin_roles: [], is_developer: false })).toBe(false);
  });

  it("returns false when admin_roles lists only unrecognized strings", () => {
    expect(profileHasAdminPortalAccess({ role: "member", admin_roles: ["unknown_role"], is_developer: false })).toBe(
      false,
    );
  });

  it("returns false when admin_roles is malformed (non-array) and role is not admin-level", () => {
    expect(profileHasAdminPortalAccess({ role: "member", admin_roles: { x: 1 } as unknown, is_developer: false })).toBe(
      false,
    );
  });
});

describe("hasAdminPortalAccess", () => {
  it("returns true for developer profiles", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "member", admin_roles: [], is_developer: true });
    const supabase = await createClient();

    expect(await hasAdminPortalAccess(supabase, "user-123")).toBe(true);
  });

  it("returns true when profile has finance in admin_roles", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "member", admin_roles: ["finance"], is_developer: false });
    const supabase = await createClient();

    expect(await hasAdminPortalAccess(supabase, "user-123")).toBe(true);
  });

  it("returns false when profile fetch errors", async () => {
    mockAuthenticatedUser();
    mockSingle.mockResolvedValue({ data: null, error: { message: "upstream" } });
    const supabase = await createClient();

    expect(await hasAdminPortalAccess(supabase, "user-123")).toBe(false);
  });

  it("returns false when profile row is missing", async () => {
    mockAuthenticatedUser();
    mockProfile(null);
    const supabase = await createClient();

    expect(await hasAdminPortalAccess(supabase, "user-123")).toBe(false);
  });
});

describe("hasAdminRole", () => {
  it("returns true when user has the specific role in admin_roles", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "admin", admin_roles: ["finance"], is_developer: false });

    expect(await hasAdminRole("finance")).toBe(true);
  });

  it("returns true for any role when user has super_admin in admin_roles", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "admin", admin_roles: ["super_admin"], is_developer: false });

    expect(await hasAdminRole("finance")).toBe(true);
    expect(await hasAdminRole("operations")).toBe(true);
    expect(await hasAdminRole("membership")).toBe(true);
    expect(await hasAdminRole("scholarship")).toBe(true);
  });

  it("returns true for any role when user is developer", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "admin", admin_roles: [], is_developer: true });

    expect(await hasAdminRole("finance")).toBe(true);
    expect(await hasAdminRole("operations")).toBe(true);
  });

  it("returns false when user doesn't have the role and isn't super_admin/developer", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "admin", admin_roles: ["finance"], is_developer: false });

    expect(await hasAdminRole("operations")).toBe(false);
  });

  it("returns false when user has no profile", async () => {
    mockAuthenticatedUser();
    mockProfile(null);

    expect(await hasAdminRole("finance")).toBe(false);
  });

  it("returns false when user is not authenticated", async () => {
    mockUnauthenticatedUser();

    expect(await hasAdminRole("finance")).toBe(false);
    // Should not query profiles table
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("returns false when admin_roles is null and user is not super_admin/developer", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "admin", admin_roles: null, is_developer: false });

    expect(await hasAdminRole("finance")).toBe(false);
  });
});

describe("getAdminRoles", () => {
  it("returns specific admin_roles for a regular admin", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "admin", admin_roles: ["finance", "operations"], is_developer: false });

    const roles = await getAdminRoles();
    expect(roles).toEqual(["finance", "operations"]);
  });

  it("returns ALL roles for super_admin users", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "admin", admin_roles: ["super_admin"], is_developer: false });

    const roles = await getAdminRoles();
    expect(roles).toEqual([...ADMIN_ROLES]);
  });

  it("returns ALL roles for developer users", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "admin", admin_roles: [], is_developer: true });

    const roles = await getAdminRoles();
    expect(roles).toEqual([...ADMIN_ROLES]);
  });

  it("returns empty array when not authenticated", async () => {
    mockUnauthenticatedUser();

    const roles = await getAdminRoles();
    expect(roles).toEqual([]);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("returns empty array when no profile found", async () => {
    mockAuthenticatedUser();
    mockProfile(null);

    const roles = await getAdminRoles();
    expect(roles).toEqual([]);
  });

  it("returns empty array when admin_roles is null", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "admin", admin_roles: null, is_developer: false });

    const roles = await getAdminRoles();
    expect(roles).toEqual([]);
  });
});

describe("requireFinanceRole", () => {
  it("returns true when user has the finance role", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "admin", admin_roles: ["finance"], is_developer: false });

    expect(await requireFinanceRole()).toBe(true);
  });

  it("returns false when user does not have the finance role", async () => {
    mockAuthenticatedUser();
    mockProfile({ role: "admin", admin_roles: ["operations"], is_developer: false });

    expect(await requireFinanceRole()).toBe(false);
  });
});

describe("REST admin subroles", () => {
  beforeEach(() => vi.stubEnv("PLAYAOS_BACKEND__SESSION", "playaos"));
  afterEach(() => vi.unstubAllEnvs());
  it("retains scoped finance access for a member without granting unrelated roles", async () => {
    mockCurrentMember.mockResolvedValue({ role: "member", adminRoles: ["finance"], isDeveloper: false });
    expect(await hasAdminRole("finance")).toBe(true);
    expect(await hasAdminRole("operations")).toBe(false);
    expect(await getAdminRoles()).toEqual(["finance"]);
    expect(createClient).not.toHaveBeenCalled();
  });
  it("does not treat broad admin membership as every subrole", async () => {
    mockCurrentMember.mockResolvedValue({ role: "admin", adminRoles: [], isDeveloper: false });
    expect(await requireFinanceRole()).toBe(false);
    expect(await getAdminRoles()).toEqual([]);
  });
  it.each([
    { adminRoles: ["super_admin"], isDeveloper: false },
    { adminRoles: [], isDeveloper: true },
  ])("preserves all-role overrides %j", async (member) => {
    mockCurrentMember.mockResolvedValue(member);
    expect(await hasAdminRole("finance")).toBe(true);
    expect(await getAdminRoles()).toEqual(ADMIN_ROLES);
  });
  it("denies missing credentials", async () => {
    mockCurrentMember.mockResolvedValue(null);
    expect(await hasAdminRole("finance")).toBe(false);
    expect(await getAdminRoles()).toEqual([]);
  });
  it("surfaces API failures without legacy authorization fallback", async () => {
    mockCurrentMember.mockRejectedValue(new Error("API unavailable"));
    await expect(hasAdminRole("finance")).rejects.toThrow("API unavailable");
    expect(createClient).not.toHaveBeenCalled();
  });
});
