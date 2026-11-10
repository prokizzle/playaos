import { PostgrestError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

// Mock cache invalidation
vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminProfiles: vi.fn(),
    memberProfile: vi.fn(),
  },
}));

// Mock contracts
vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    assertValidProfileStatus: vi.fn((status: string) => {
      if (!["active", "inactive", "pending", "suspended"].includes(status)) {
        throw new Error(`Invalid profile status: ${status}`);
      }
    }),
    assertValidProfileTransition: vi.fn((from: string, to: string) => {
      if (from === "suspended" && to === "active") {
        throw new Error("Invalid transition from suspended to active");
      }
    }),
  };
});

// Mock analytics
vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    PROFILE_ROLE_UPDATED: "Profile Role Updated",
    PROFILE_STATUS_UPDATED: "Profile Status Updated",
    PROFILE_UPDATED_ADMIN: "Profile Updated (Admin)",
    USER_INVITED: "User Invited",
    PROFILE_DELETED: "Profile Deleted",
  },
  identifyFromDb: vi.fn(),
  track: vi.fn(),
}));

// Mock error handler and helpers
vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>, _opts?: unknown) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }),
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn(() => Promise.resolve({ id: "admin-user-123" })),
  unwrap: vi.fn((result: { data: unknown; error: unknown }) => {
    if (result.error) throw result.error;
    return result.data;
  }),
  unwrapMutation: vi.fn((result: { error: unknown }) => {
    if (result.error) throw result.error;
  }),
}));

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

// Mock camp years helper
vi.mock("@/lib/queries/camp-years", () => ({
  upsertCampYear: vi.fn().mockResolvedValue({ error: null }),
}));

/**
 * Authorization state for the admin guard every action in this file now runs.
 * Hoisted because `vi.mock` factories are evaluated before module-level consts
 * are initialized. Tests flip these to exercise denial paths; the top-level
 * beforeEach restores the defaults so a denial never leaks into the next test.
 */
const { authz } = vi.hoisted(() => ({
  authz: {
    isAdmin: true,
    isSuperAdmin: true,
    /** Whether the profile being acted UPON currently holds admin privilege. */
    targetIsAdmin: false,
    /** admin_roles currently on the profile being acted upon. */
    targetAdminRoles: [] as string[],
    /** When set, the target-profile lookup fails with this message. */
    targetLookupError: null as string | null,
  },
}));

// The privilege checks read the *target* profile, so its current state has to be
// controllable independently of the caller's.
vi.mock("@/lib/auth/admin-portal-access", () => ({
  profileHasAdminPortalAccess: vi.fn(() => authz.targetIsAdmin),
}));

vi.mock("@/lib/queries", async () => {
  const actual = await vi.importActual<typeof import("@/lib/queries")>("@/lib/queries");
  return {
    ...actual,
    // Intercept ONLY the privilege lookups (the ones asking for admin_roles).
    // Every other caller — updateProfileStatus, getProfileById, updateProfileFull —
    // keeps the real implementation driven through mockServiceFrom.
    getProfileById: vi.fn(async (client: unknown, id: string, fields: string, ...rest: unknown[]) => {
      if (!fields.includes("admin_roles")) {
        return (actual.getProfileById as unknown as (...a: unknown[]) => Promise<unknown>)(client, id, fields, ...rest);
      }
      // Lets a test simulate the database being unreadable, so the privilege
      // check's fail-closed behaviour is actually exercised.
      if (authz.targetLookupError) {
        return { data: null, error: { message: authz.targetLookupError } };
      }
      return {
        data: {
          id,
          role: authz.targetIsAdmin ? "admin" : "member",
          admin_roles: authz.targetAdminRoles,
          is_developer: false,
        },
        error: null,
      };
    }),
  };
});

vi.mock("@/lib/queries/profiles", async () => {
  const actual = await vi.importActual<typeof import("@/lib/queries/profiles")>("@/lib/queries/profiles");
  return {
    ...actual,
    requireAdminProfile: vi.fn(async () => {
      if (!authz.isAdmin) throw new Error("Admin access required");
      return { id: "admin-user-123", role: "admin", status: "active" };
    }),
    requireAdminProfileWithRoles: vi.fn(async () => {
      if (!authz.isAdmin) throw new Error("Admin access required");
      return { adminRoles: authz.isSuperAdmin ? ["super_admin"] : ["finance"], isDeveloper: false };
    }),
  };
});

beforeEach(() => {
  authz.isAdmin = true;
  authz.isSuperAdmin = true;
  authz.targetIsAdmin = false;
  authz.targetAdminRoles = [];
  authz.targetLookupError = null;
});

// Top-level mock function references
const mockGetUser = vi.fn();
const mockAuthFrom = vi.fn();
const mockServiceFrom = vi.fn();
const mockServiceAuth = {
  admin: {
    inviteUserByEmail: vi.fn(),
    createUser: vi.fn(),
    deleteUser: vi.fn(),
  },
};

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: mockAuthFrom,
    }),
  ),
  createServiceClient: vi.fn(() => ({
    from: mockServiceFrom,
    auth: mockServiceAuth,
  })),
}));

import { invalidate } from "@/lib/cache";
import { requireAuth } from "@/lib/errors/helpers";
import { requireAdminProfile } from "@/lib/queries/profiles";

import {
  deleteProfile,
  getProfileById,
  getProfileEditHistory,
  getProfiles,
  inviteUser,
  updateAdminRoles,
  updateAttendanceResponse,
  updateProfile,
  updateProfileFull,
  updateProfileRole,
  updateProfileStatus,
} from "./actions";

// ---------------------------------------------------------------------------
// getProfiles
// ---------------------------------------------------------------------------
describe("getProfiles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns profiles with default pagination", async () => {
    const mockProfiles = [
      {
        id: "p1",
        name: "Alice",
        email: "alice@test.com",
        role: "member",
        status: "active",
      },
    ];
    const mockQuery = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      // biome-ignore lint/suspicious/noThenProperty: mock Supabase thenable chain
      then: (resolve: (val: unknown) => void) =>
        Promise.resolve({
          data: mockProfiles,
          error: null,
          count: 1,
        }).then(resolve),
    };
    // Make it also awaitable directly
    Object.assign(
      mockQuery,
      Promise.resolve({
        data: mockProfiles,
        error: null,
        count: 1,
      }),
    );
    mockServiceFrom.mockReturnValue(mockQuery);

    const result = await getProfiles();

    expect(result.data).toEqual(mockProfiles);
    expect(result.total).toBe(1);
  });

  it("applies role filter", async () => {
    const mockEq = vi.fn();
    const mockQuery = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn(() => ({
        eq: mockEq.mockResolvedValue({
          data: [],
          error: null,
          count: 0,
        }),
      })),
    };
    mockServiceFrom.mockReturnValue(mockQuery);

    await getProfiles({ role: "admin" });

    expect(mockEq).toHaveBeenCalledWith("role", "admin");
  });

  it("applies search filter", async () => {
    const mockOr = vi.fn().mockResolvedValue({
      data: [],
      error: null,
      count: 0,
    });
    const mockQuery = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn(() => ({
        or: mockOr,
      })),
    };
    mockServiceFrom.mockReturnValue(mockQuery);

    await getProfiles({ search: "alice" });

    expect(mockOr).toHaveBeenCalledWith('name.ilike."%alice%",email.ilike."%alice%"');
  });

  it("quotes a search term containing filter-tree syntax", async () => {
    // Raw interpolation let `,` split the OR group — a 500 at best
    // (WAFFLES-ADMIN-8Z), an injected filter branch at worst.
    const mockOr = vi.fn().mockResolvedValue({ data: [], error: null, count: 0 });
    mockServiceFrom.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn(() => ({ or: mockOr })),
    });

    await getProfiles({ search: "x,status.eq.active" });

    expect(mockOr).toHaveBeenCalledWith('name.ilike."%x,status.eq.active%",email.ilike."%x,status.eq.active%"');
  });

  it("returns empty array on error", async () => {
    const mockQuery = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({
        data: null,
        error: { message: "Database error" },
        count: null,
      }),
    };
    mockServiceFrom.mockReturnValue(mockQuery);

    const result = await getProfiles();

    expect(result).toEqual({ data: [], total: 0 });
  });

  it("skips role filter when role is 'all'", async () => {
    const mockQuery = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({
        data: [],
        error: null,
        count: 0,
      }),
    };
    mockServiceFrom.mockReturnValue(mockQuery);

    await getProfiles({ role: "all" });

    // range resolves directly so no .eq was chained
    expect(mockQuery.range).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// updateProfileRole
// ---------------------------------------------------------------------------
describe("updateProfileRole", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("updates role successfully when authenticated", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockReturnValue({
      update: vi.fn(() => ({ eq: mockEq })),
    });

    const result = await updateProfileRole("profile-1", "admin");

    expect(result).toEqual({ success: true });
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("lets a plain admin change a non-escalating role", async () => {
    authz.isSuperAdmin = false;
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockReturnValue({ update: vi.fn(() => ({ eq: mockEq })) });

    const result = await updateProfileRole("profile-1", "member");

    expect(result).toEqual({ success: true });
  });

  it("blocks a plain admin from granting an admin role", async () => {
    // Granting "admin" mints a peer with the same powers, so it is super-admin only.
    authz.isSuperAdmin = false;

    const result = await updateProfileRole("attacker-1", "admin");

    expect(result).toEqual({ error: "Only super admins can grant an admin role" });
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("blocks a plain admin from granting super_admin", async () => {
    authz.isSuperAdmin = false;

    const result = await updateProfileRole("attacker-1", "super_admin");

    expect(result).toEqual({ error: "Only super admins can grant an admin role" });
  });

  it("refuses rather than proceeding when the target lookup fails", async () => {
    // The privilege check decides whether a super-admin gate runs. Swallowing a
    // lookup error would make it fail OPEN — during a database blip a plain
    // admin could demote a peer ungated. It must fail closed instead.
    authz.isSuperAdmin = false;
    authz.targetLookupError = "connection reset";

    const result = await updateProfileRole("victim-admin", "member");

    expect(result).toEqual({ error: "Could not verify permissions for this change. No change was made." });
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("blocks a plain admin from DEMOTING another admin", async () => {
    // Revocation is the half a check on the incoming value alone misses:
    // "member" is not escalating, but demoting an admin locks them out of the
    // portal entirely, so it is equally an escalation primitive.
    authz.isSuperAdmin = false;
    authz.targetIsAdmin = true;

    const result = await updateProfileRole("victim-admin", "member");

    expect(result).toEqual({ error: "Only super admins can remove another admin's access" });
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("lets a super admin demote another admin", async () => {
    authz.isSuperAdmin = true;
    authz.targetIsAdmin = true;
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockReturnValue({ update: vi.fn(() => ({ eq: mockEq })) });

    const result = await updateProfileRole("victim-admin", "member");

    expect(result).toEqual({ success: true });
  });

  it("does not require super admin to change a non-admin's role", async () => {
    authz.isSuperAdmin = false;
    authz.targetIsAdmin = false;
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockReturnValue({ update: vi.fn(() => ({ eq: mockEq })) });

    const result = await updateProfileRole("ordinary-member", "applicant");

    expect(result).toEqual({ success: true });
  });

  it("denies a caller who is not an admin", async () => {
    vi.mocked(requireAdminProfile).mockRejectedValueOnce(new Error("Admin access required"));

    const result = await updateProfileRole("profile-1", "admin");

    expect(result).toEqual({ error: "Admin access required" });
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
    // The guard must run before any query — this action bypasses RLS.
    // Asserting on the side effect rather than on mockServiceFrom: with
    // requireAdminProfile mocked to reject, no query would be issued either
    // way, so a "no queries" assertion here would pass for the wrong reason.
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("returns error when database update fails", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    const mockEq = vi.fn().mockResolvedValue({
      error: { message: "Update failed" },
    });
    mockServiceFrom.mockReturnValue({
      update: vi.fn(() => ({ eq: mockEq })),
    });

    const result = await updateProfileRole("profile-1", "admin");

    expect(result).toEqual({ error: "Update failed" });
  });
});

// ---------------------------------------------------------------------------
// updateProfileStatus
// ---------------------------------------------------------------------------
describe("updateProfileStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("updates status successfully with valid transition", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });

    // Mock fetching current profile status
    const mockSingle = vi.fn().mockResolvedValue({
      data: { status: "pending" },
    });
    const mockSelectEq = vi.fn().mockReturnValue({ single: mockSingle });
    const mockSelect = vi.fn().mockReturnValue({ eq: mockSelectEq });

    // Mock update call
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockUpdateEq });

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return { select: mockSelect, update: mockUpdate };
      }
      return {};
    });

    const result = await updateProfileStatus("profile-1", "active");

    expect(result).toEqual({ success: true });
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("denies a caller who is not an admin", async () => {
    vi.mocked(requireAdminProfile).mockRejectedValueOnce(new Error("Admin access required"));

    const result = await updateProfileStatus("profile-1", "active");

    expect(result).toEqual({ error: "Admin access required" });
    // Asserting on the side effect rather than on mockServiceFrom: with
    // requireAdminProfile mocked to reject, no query would be issued either
    // way, so a "no queries" assertion here would pass for the wrong reason.
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("returns error for invalid status value", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });

    const result = await updateProfileStatus("profile-1", "nonexistent_status");

    expect(result).toEqual({
      error: "Invalid status: nonexistent_status",
    });
  });

  it("returns error when profile not found", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    const mockSingle = vi.fn().mockResolvedValue({
      data: null,
    });
    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({ single: mockSingle })),
      })),
    });

    const result = await updateProfileStatus("profile-1", "active");

    expect(result).toEqual({ error: "Profile not found" });
  });

  it("returns error for invalid status transition", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    const mockSingle = vi.fn().mockResolvedValue({
      data: { status: "suspended" },
    });
    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({ single: mockSingle })),
      })),
    });

    const result = await updateProfileStatus("profile-1", "active");

    expect(result).toEqual({
      error: "Invalid transition from suspended to active",
    });
  });
});

// ---------------------------------------------------------------------------
// updateProfile (admin quick-edit)
// ---------------------------------------------------------------------------
describe("updateProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("updates profile fields successfully", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockReturnValue({
      update: vi.fn(() => ({ eq: mockEq })),
    });

    const result = await updateProfile("profile-1", {
      first_name: "Jane",
      last_name: "Doe",
    });

    expect(result).toEqual({ success: true });
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns success when no fields to update", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });

    const result = await updateProfile("profile-1", {});

    expect(result).toEqual({ success: true });
    // Should not call service client when there are no updates
    // Asserting on the side effect rather than on mockServiceFrom: with
    // requireAdminProfile mocked to reject, no query would be issued either
    // way, so a "no queries" assertion here would pass for the wrong reason.
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("denies a caller who is not an admin", async () => {
    vi.mocked(requireAdminProfile).mockRejectedValueOnce(new Error("Admin access required"));

    const result = await updateProfile("profile-1", {
      first_name: "Jane",
    });

    expect(result).toEqual({ error: "Admin access required" });
  });

  it("returns error when database update fails", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    const mockEq = vi.fn().mockResolvedValue({
      error: { message: "Update failed" },
    });
    mockServiceFrom.mockReturnValue({
      update: vi.fn(() => ({ eq: mockEq })),
    });

    const result = await updateProfile("profile-1", {
      first_name: "Jane",
    });

    expect(result).toEqual({ error: "Update failed" });
  });
});

// ---------------------------------------------------------------------------
// updateAdminRoles
// ---------------------------------------------------------------------------
describe("updateAdminRoles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("updates admin roles successfully", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockReturnValue({
      update: vi.fn(() => ({ eq: mockEq })),
    });

    const result = await updateAdminRoles("profile-1", ["operations", "finance"]);

    expect(result).toEqual({ success: true });
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("denies a caller who is not an admin", async () => {
    vi.mocked(requireAdminProfile).mockRejectedValueOnce(new Error("Admin access required"));

    const result = await updateAdminRoles("profile-1", ["operations"]);

    expect(result).toEqual({ error: "Admin access required" });
    // Asserting on the side effect rather than on mockServiceFrom: with
    // requireAdminProfile mocked to reject, no query would be issued either
    // way, so a "no queries" assertion here would pass for the wrong reason.
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("denies a non-admin trying to grant themselves a non-super_admin role", async () => {
    // The pre-existing super_admin branch would not have fired for "finance",
    // so without the baseline guard this was self-service privilege escalation.
    vi.mocked(requireAdminProfile).mockRejectedValueOnce(new Error("Admin access required"));

    const result = await updateAdminRoles("attacker-1", ["finance"]);

    expect(result).toEqual({ error: "Admin access required" });
    // Asserting on the side effect rather than on mockServiceFrom: with
    // requireAdminProfile mocked to reject, no query would be issued either
    // way, so a "no queries" assertion here would pass for the wrong reason.
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// inviteUser
// ---------------------------------------------------------------------------
describe("inviteUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function makeFormData(overrides: Record<string, string> = {}) {
    const fd = new FormData();
    fd.set("first_name", overrides.first_name ?? "Jane");
    fd.set("last_name", overrides.last_name ?? "Doe");
    fd.set("email", overrides.email ?? "jane@test.com");
    fd.set("phone", overrides.phone ?? "555-1234");
    fd.set("role", overrides.role ?? "member");
    fd.set("status", overrides.status ?? "active");
    if (overrides.send_invite === "on") {
      fd.set("send_invite", "on");
    }
    return fd;
  }

  it("creates user successfully without sending invite", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    mockServiceAuth.admin.createUser.mockResolvedValue({
      data: { user: { id: "new-user-1" } },
      error: null,
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockReturnValue({
      update: vi.fn(() => ({ eq: mockUpdateEq })),
    });

    const result = await inviteUser(makeFormData());

    expect(result).toEqual({ success: true });
    expect(mockServiceAuth.admin.createUser).toHaveBeenCalled();
    expect(mockServiceAuth.admin.inviteUserByEmail).not.toHaveBeenCalled();
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("invites user by email when send_invite is on", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    mockServiceAuth.admin.inviteUserByEmail.mockResolvedValue({
      data: { user: { id: "new-user-2" } },
      error: null,
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockReturnValue({
      update: vi.fn(() => ({ eq: mockUpdateEq })),
    });

    const result = await inviteUser(makeFormData({ send_invite: "on" }));

    expect(result).toEqual({ success: true });
    expect(mockServiceAuth.admin.inviteUserByEmail).toHaveBeenCalled();
  });

  it("returns error when email already exists", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    mockServiceAuth.admin.createUser.mockResolvedValue({
      data: { user: null },
      error: {
        message: "A user with this email has already been registered",
      },
    });

    const result = await inviteUser(makeFormData());

    expect(result).toEqual({
      error: "A user with this email already exists",
    });
  });

  it("denies a caller who is not an admin", async () => {
    vi.mocked(requireAdminProfile).mockRejectedValueOnce(new Error("Admin access required"));

    const result = await inviteUser(makeFormData());

    expect(result).toEqual({ error: "Admin access required" });
    expect(mockServiceAuth.admin.createUser).not.toHaveBeenCalled();
  });

  it("returns generic error for other create failures", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    mockServiceAuth.admin.createUser.mockResolvedValue({
      data: { user: null },
      error: { message: "Service unavailable" },
    });

    const result = await inviteUser(makeFormData());

    expect(result).toEqual({ error: "Service unavailable" });
  });
});

// ---------------------------------------------------------------------------
// updateProfileFull
// ---------------------------------------------------------------------------
describe("updateProfileFull", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("updates profile and logs changes via withErrorHandling", async () => {
    // Mock the profile fetch (before state)
    const mockSelectSingle = vi.fn().mockResolvedValue({
      data: { first_name: "Old", last_name: "Name" },
      error: null,
    });
    // Mock the update mutation
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    // Mock the audit log insert
    const mockInsert = vi.fn().mockResolvedValue({ error: null });

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockSelectSingle,
            })),
          })),
          update: vi.fn(() => ({
            eq: mockUpdateEq,
          })),
        };
      }
      if (table === "profile_edit_logs") {
        return { insert: mockInsert };
      }
      return {};
    });

    const result = await updateProfileFull("profile-1", {
      first_name: "New",
      last_name: "Name",
    } as never);

    expect(result).toEqual({
      success: true,
      data: undefined,
    });
    expect(invalidate.adminProfiles).toHaveBeenCalled();
    expect(invalidate.memberProfile).toHaveBeenCalled();
  });

  it("returns error when update mutation fails", async () => {
    const mockSelectSingle = vi.fn().mockResolvedValue({
      data: { first_name: "Old", last_name: "Name" },
      error: null,
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({
      error: { message: "Constraint violation" },
    });

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockSelectSingle,
            })),
          })),
          update: vi.fn(() => ({
            eq: mockUpdateEq,
          })),
        };
      }
      return {};
    });

    const result = await updateProfileFull("profile-1", {
      first_name: "New",
      last_name: "Name",
    } as never);

    expect(result).toEqual({
      success: false,
      error: expect.stringContaining("Constraint violation"),
    });
  });
});

// ---------------------------------------------------------------------------
// getProfileEditHistory
// ---------------------------------------------------------------------------
describe("getProfileEditHistory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns an empty array for a caller who is not an admin", async () => {
    vi.mocked(requireAdminProfile).mockRejectedValueOnce(new Error("Admin access required"));

    const result = await getProfileEditHistory("profile-1");

    expect(result).toEqual([]);
    // Asserting on the side effect rather than on mockServiceFrom: with
    // requireAdminProfile mocked to reject, no query would be issued either
    // way, so a "no queries" assertion here would pass for the wrong reason.
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("returns formatted history with editor names", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });

    const mockLogs = [
      {
        id: "log-1",
        editor_user_id: "editor-1",
        changes: { first_name: { from: "Old", to: "New" } },
        created_at: "2026-01-01T00:00:00Z",
      },
    ];

    const mockEditors = [{ id: "editor-1", name: "Editor One" }];

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profile_edit_logs") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(() => ({
                limit: vi.fn().mockResolvedValue({
                  data: mockLogs,
                  error: null,
                }),
              })),
            })),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            in: vi.fn().mockResolvedValue({
              data: mockEditors,
            }),
          })),
        };
      }
      return {};
    });

    const result = await getProfileEditHistory("profile-1");

    expect(result).toEqual([
      {
        id: "log-1",
        editorName: "Editor One",
        changes: { first_name: { from: "Old", to: "New" } },
        createdAt: "2026-01-01T00:00:00Z",
      },
    ]);
  });

  it("returns empty array when no logs exist", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });

    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(() => ({
            limit: vi.fn().mockResolvedValue({
              data: [],
              error: null,
            }),
          })),
        })),
      })),
    });

    const result = await getProfileEditHistory("profile-1");

    expect(result).toEqual([]);
  });

  it("propagates history database failures instead of treating them as empty", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });

    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(() => ({
            limit: vi.fn().mockResolvedValue({
              data: null,
              error: { message: "DB error" },
            }),
          })),
        })),
      })),
    });

    await expect(getProfileEditHistory("profile-1")).rejects.toMatchObject({ message: "DB error" });
  });
});

// ---------------------------------------------------------------------------
// getProfileById
// ---------------------------------------------------------------------------
describe("getProfileById", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null for a caller who is not an admin", async () => {
    vi.mocked(requireAdminProfile).mockRejectedValueOnce(new Error("Admin access required"));

    const result = await getProfileById("profile-1");

    expect(result).toBeNull();
  });

  it("returns profile when authenticated", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    const mockProfile = {
      id: "profile-1",
      name: "Jane Doe",
      role: "member",
    };
    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn().mockResolvedValue({
            data: mockProfile,
            error: null,
          }),
        })),
      })),
    });

    const result = await getProfileById("profile-1");

    expect(result).toEqual(mockProfile);
  });

  it("returns null on database error", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn().mockResolvedValue({
            data: null,
            error: { message: "Not found" },
          }),
        })),
      })),
    });

    const result = await getProfileById("profile-1");

    expect(result).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// deleteProfile
// ---------------------------------------------------------------------------
describe("deleteProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deletes profile and related records successfully", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });

    const mockIn = vi.fn().mockResolvedValue({ error: null });
    const mockSelectEq = vi.fn().mockReturnValue({
      single: vi.fn().mockResolvedValue({ data: { email: "test@example.com" }, error: null }),
    });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({ eq: mockSelectEq })),
          delete: vi.fn(() => ({ in: mockIn })),
          update: vi.fn(() => ({ in: mockIn })),
        };
      }
      return {
        delete: vi.fn(() => ({ in: mockIn })),
        update: vi.fn(() => ({ in: mockIn })),
      };
    });
    mockServiceAuth.admin.deleteUser.mockResolvedValue({
      error: null,
    });

    const result = await deleteProfile("profile-1");

    expect(result).toEqual({ success: true });
    expect(mockServiceAuth.admin.deleteUser).toHaveBeenCalledWith("profile-1");
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("denies a caller who is not an admin", async () => {
    vi.mocked(requireAdminProfile).mockRejectedValueOnce(new Error("Admin access required"));

    const result = await deleteProfile("profile-1");

    expect(result).toEqual({ error: "Admin access required" });
    expect(mockServiceAuth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it("returns error when auth user deletion fails", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    const mockIn = vi.fn().mockResolvedValue({ error: null });
    const mockSelectEq = vi.fn().mockReturnValue({
      single: vi.fn().mockResolvedValue({ data: { email: "test@example.com" }, error: null }),
    });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({ eq: mockSelectEq })),
          delete: vi.fn(() => ({ in: mockIn })),
          update: vi.fn(() => ({ in: mockIn })),
        };
      }
      return {
        delete: vi.fn(() => ({ in: mockIn })),
        update: vi.fn(() => ({ in: mockIn })),
      };
    });
    mockServiceAuth.admin.deleteUser.mockResolvedValue({
      error: { message: "Cannot delete user" },
    });

    const result = await deleteProfile("profile-1");

    expect(result).toEqual({ error: "Cannot delete user" });
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Additional branch coverage
// ---------------------------------------------------------------------------

describe("getProfiles — uncovered branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("applies status filter when status is not 'all'", async () => {
    const mockEq = vi.fn().mockResolvedValue({ data: [], error: null, count: 0 });
    const mockQuery = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn(() => ({ eq: mockEq })),
    };
    mockServiceFrom.mockReturnValue(mockQuery);

    await getProfiles({ status: "active" });

    expect(mockEq).toHaveBeenCalledWith("status", "active");
  });

  it("uses ?? fallbacks when data and count are null but no error", async () => {
    const mockQuery = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: null, error: null, count: null }),
    };
    mockServiceFrom.mockReturnValue(mockQuery);

    const result = await getProfiles();

    expect(result).toEqual({ data: [], total: 0 });
  });
});

describe("updateAdminRoles — uncovered branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when invalid roles are provided", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });

    const result = await updateAdminRoles("profile-1", ["not_a_real_role_xyz"]);

    expect(result).toEqual({ error: expect.stringContaining("not_a_real_role_xyz") });
  });

  it("returns error when non-super-admin tries to assign super_admin role", async () => {
    // Caller is a legitimate admin, just not a super admin.
    authz.isSuperAdmin = false;

    const result = await updateAdminRoles("profile-1", ["super_admin"]);

    expect(result).toEqual({ error: "Only super admins can assign the super_admin role" });
  });

  it("refuses rather than stripping when the target lookup fails", async () => {
    // Same fail-open shape: an unreadable target yields an empty role list, so
    // revokesSuperAdmin computes false and the strip would proceed ungated.
    authz.isSuperAdmin = false;
    authz.targetLookupError = "connection reset";

    const result = await updateAdminRoles("victim-super-admin", ["finance"]);

    expect(result).toEqual({ error: "Could not verify permissions for this change. No change was made." });
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("blocks a plain admin from STRIPPING super_admin off someone", async () => {
    // The write is a full replacement, so an array that merely omits
    // "super_admin" revokes it. A check that inspects only the argument never
    // fires here — which is what made this the more damaging direction.
    authz.isSuperAdmin = false;
    authz.targetAdminRoles = ["super_admin", "finance"];

    const result = await updateAdminRoles("victim-super-admin", ["finance"]);

    expect(result).toEqual({ error: "Only super admins can remove the super_admin role" });
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("blocks a plain admin from clearing all roles off a super admin", async () => {
    authz.isSuperAdmin = false;
    authz.targetAdminRoles = ["super_admin"];

    const result = await updateAdminRoles("victim-super-admin", []);

    expect(result).toEqual({ error: "Only super admins can remove the super_admin role" });
  });

  it("lets a super admin revoke super_admin", async () => {
    authz.isSuperAdmin = true;
    authz.targetAdminRoles = ["super_admin", "finance"];
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockReturnValue({ update: vi.fn(() => ({ eq: mockEq })) });

    const result = await updateAdminRoles("victim-super-admin", ["finance"]);

    expect(result).toEqual({ success: true });
  });

  it("succeeds when a super_admin assigns super_admin role", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "super-admin-1" } } });
    // Auth client returns a super_admin caller profile
    mockAuthFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn().mockResolvedValue({
            data: { admin_roles: ["super_admin"], is_developer: false },
            error: null,
          }),
        })),
      })),
    });
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockReturnValue({
      update: vi.fn(() => ({ eq: mockEq })),
    });

    const result = await updateAdminRoles("profile-1", ["super_admin"]);

    expect(result).toEqual({ success: true });
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });
});

describe("inviteUser — uncovered branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function makeFormData(overrides: Record<string, string> = {}) {
    const fd = new FormData();
    fd.set("first_name", overrides.first_name ?? "Jane");
    fd.set("last_name", overrides.last_name ?? "Doe");
    fd.set("email", overrides.email ?? "jane@test.com");
    fd.set("phone", overrides.phone ?? "555-1234");
    fd.set("role", overrides.role ?? "member");
    fd.set("status", overrides.status ?? "active");
    if (overrides.send_invite === "on") fd.set("send_invite", "on");
    if (overrides.virgin_burner === "on") fd.set("virgin_burner", "on");
    return fd;
  }

  it("skips profile update when newUser.user is null after createUser", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    // No error, but user is null (edge case)
    mockServiceAuth.admin.createUser.mockResolvedValue({ data: { user: null }, error: null });

    const result = await inviteUser(makeFormData());

    expect(result).toEqual({ success: true });
    // Here the "no queries" assertion IS the point — this test is about skipping
    // the profile update when createUser returns a null user, not about a denial.
    expect(mockServiceFrom).not.toHaveBeenCalled();
  });

  it("logs error when profile update fails after user creation", async () => {
    const { logError } = await import("@/lib/errors/logger");
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    mockServiceAuth.admin.createUser.mockResolvedValue({
      data: { user: { id: "new-user-1" } },
      error: null,
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: { message: "Profile update failed" } });
    mockServiceFrom.mockReturnValue({
      update: vi.fn(() => ({ eq: mockUpdateEq })),
    });

    const result = await inviteUser(makeFormData());

    expect(result).toEqual({ success: true }); // still succeeds
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Profile update failed" }),
      expect.objectContaining({ action: "inviteUser.updateProfile" }),
    );
  });

  it("sets burning_man_before=false when virgin_burner is checked", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    mockServiceAuth.admin.createUser.mockResolvedValue({
      data: { user: { id: "new-user-1" } },
      error: null,
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpdate = vi.fn(() => ({ eq: mockUpdateEq }));
    mockServiceFrom.mockReturnValue({ update: mockUpdate });

    await inviteUser(makeFormData({ virgin_burner: "on" }));

    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ burning_man_before: false }));
  });
});

describe("updateProfileFull — uncovered branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("skips diff computation when before profile is null", async () => {
    // queryProfileById returns null data → if (before) is false → no audit log
    const mockSelectSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const mockInsert = vi.fn().mockResolvedValue({ error: null });

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSelectSingle })) })),
          update: vi.fn(() => ({ eq: mockUpdateEq })),
        };
      }
      if (table === "profile_edit_logs") return { insert: mockInsert };
      return {};
    });

    const result = await updateProfileFull("profile-1", { first_name: "New" } as never);

    expect(result.success).toBe(true);
    expect(mockInsert).not.toHaveBeenCalled();
  });
});

describe("getProfileEditHistory — uncovered branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses 'Unknown' for editors not in profiles result", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    const mockLogs = [
      {
        id: "log-1",
        editor_user_id: "missing-editor",
        changes: {},
        created_at: "2026-01-01T00:00:00Z",
      },
    ];
    // Profiles query returns empty array — editor not found
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profile_edit_logs") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(() => ({
                limit: vi.fn().mockResolvedValue({ data: mockLogs, error: null }),
              })),
            })),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            in: vi.fn().mockResolvedValue({ data: [] }),
          })),
        };
      }
      return {};
    });

    const result = await getProfileEditHistory("profile-1");

    expect(result[0].editorName).toBe("Unknown");
  });

  it("uses 'Unknown' for editors with null name in profiles result", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    const mockLogs = [
      { id: "log-1", editor_user_id: "editor-null-name", changes: {}, created_at: "2026-01-01T00:00:00Z" },
    ];
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profile_edit_logs") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(() => ({
                limit: vi.fn().mockResolvedValue({ data: mockLogs, error: null }),
              })),
            })),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            in: vi.fn().mockResolvedValue({ data: [{ id: "editor-null-name", name: null }] }),
          })),
        };
      }
      return {};
    });

    const result = await getProfileEditHistory("profile-1");

    // e.name is null → name ?? "Unknown" → "Unknown"
    expect(result[0].editorName).toBe("Unknown");
  });

  it("returns empty array when data is null without an error", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    mockServiceFrom.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(() => ({
            limit: vi.fn().mockResolvedValue({ data: null, error: null }),
          })),
        })),
      })),
    });

    const result = await getProfileEditHistory("profile-1");

    expect(result).toEqual([]);
  });

  it("uses empty array when editors query returns null (line 416 branch 85 arm 1)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    const mockLogs = [{ id: "log-1", editor_user_id: "editor-1", changes: {}, created_at: "2024-01-01" }];
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profile_edit_logs") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(() => ({
                limit: vi.fn().mockResolvedValue({ data: mockLogs, error: null }),
              })),
            })),
          })),
        };
      }
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            in: vi.fn().mockResolvedValue({ data: null }), // editors null → fallback to []
          })),
        };
      }
      return {};
    });

    const result = await getProfileEditHistory("profile-1");

    expect(result[0].editorName).toBe("Unknown");
  });
});

describe("updateProfileStatus — additional branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when status update query fails (line 125 branch 14 arm 0)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({ data: { status: "pending" } }),
            })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ error: { message: "Status update failed" } }),
          })),
        };
      }
      return {};
    });

    const result = await updateProfileStatus("profile-1", "active");

    expect(result).toEqual({ error: "Status update failed" });
  });
});

describe("updateProfile — additional branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("updates profile when phone is explicitly provided (line 156 branch 18 arm 0)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockReturnValue({
      update: vi.fn(() => ({ eq: mockEq })),
    });

    const result = await updateProfile("profile-1", { phone: "555-9999" });

    expect(result).toEqual({ success: true });
  });
});

describe("updateAdminRoles — DB error branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when admin roles update fails (line 207 branch 26 arm 0)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    mockServiceFrom.mockReturnValue({
      update: vi.fn(() => ({
        eq: vi.fn().mockResolvedValue({ error: { message: "Roles update failed" } }),
      })),
    });

    const result = await updateAdminRoles("profile-1", ["operations"]);

    expect(result).toEqual({ error: "Roles update failed" });
  });
});

describe("inviteUser — empty phone branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses null when phone is empty string (line 238/264 branch 28/33 arm 1)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } } });
    mockServiceAuth.admin.createUser.mockResolvedValue({
      data: { user: { id: "new-user" } },
      error: null,
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockReturnValue({
      update: vi.fn(() => ({ eq: mockUpdateEq })),
    });

    const fd = new FormData();
    fd.set("first_name", "Jane");
    fd.set("last_name", "Doe");
    fd.set("email", "jane@test.com");
    fd.set("phone", ""); // empty phone → null
    fd.set("role", "member");
    fd.set("status", "active");
    const result = await inviteUser(fd);

    expect(result).toEqual({ success: true });
    const callArgs = mockServiceAuth.admin.createUser.mock.calls[0][0];
    expect(callArgs.user_metadata.phone).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// updateAttendanceResponse
// ---------------------------------------------------------------------------
describe("updateAttendanceResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function makeServiceFromMock(beforeValue: string | null = null) {
    return (table: string) => {
      if (table === "member_camp_years") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: beforeValue !== null ? { attendance_response: beforeValue } : null,
                  error: null,
                }),
              })),
            })),
          })),
        };
      }
      if (table === "profile_edit_logs") {
        return { insert: vi.fn().mockResolvedValue({ error: null }) };
      }
      return {};
    };
  }

  it("returns error when not authenticated", async () => {
    vi.mocked(requireAuth).mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await updateAttendanceResponse("profile-1", "attending");

    expect(result).toEqual({ success: false, error: "Not authenticated" });
  });

  it("returns error when caller is not an admin", async () => {
    vi.mocked(requireAdminProfile).mockRejectedValueOnce(new Error("Admin access required"));

    const result = await updateAttendanceResponse("profile-1", "attending");

    expect(result).toEqual({ success: false, error: "Admin access required" });
  });

  it("returns error for invalid attendance response value", async () => {
    const result = await updateAttendanceResponse("profile-1", "bad_value" as never);

    expect(result).toEqual({ success: false, error: expect.stringContaining("bad_value") });
  });

  it("upserts and returns success when response is valid", async () => {
    mockServiceFrom.mockImplementation(makeServiceFromMock(null));

    const result = await updateAttendanceResponse("profile-1", "attending");

    expect(result).toEqual(expect.objectContaining({ success: true }));
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns success when response is null (clearing the field)", async () => {
    mockServiceFrom.mockImplementation(makeServiceFromMock("attending"));

    const result = await updateAttendanceResponse("profile-1", null);

    expect(result).toEqual(expect.objectContaining({ success: true }));
  });

  it("accepts super_admin role (regression: don't block non-admin role)", async () => {
    vi.mocked(requireAdminProfile).mockResolvedValueOnce({
      id: "super-admin-1",
      role: "super_admin",
      status: "active",
    } as never);
    mockServiceFrom.mockImplementation(makeServiceFromMock(null));

    const result = await updateAttendanceResponse("profile-1", "attending");

    expect(result).toEqual(expect.objectContaining({ success: true }));
  });

  it("writes audit log when value changes", async () => {
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { attendance_response: "undecided" }, error: null }),
              })),
            })),
          })),
        };
      }
      if (table === "profile_edit_logs") return { insert: mockInsert };
      return {};
    });

    await updateAttendanceResponse("profile-1", "attending");

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        profile_id: "profile-1",
        editor_user_id: "admin-user-123",
        changes: expect.objectContaining({ attendance_response: { from: "undecided", to: "attending" } }),
      }),
    );
  });

  it("skips audit log when value is unchanged", async () => {
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { attendance_response: "attending" }, error: null }),
              })),
            })),
          })),
        };
      }
      if (table === "profile_edit_logs") return { insert: mockInsert };
      return {};
    });

    await updateAttendanceResponse("profile-1", "attending");

    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns error when upsertCampYear fails", async () => {
    const { upsertCampYear } = await import("@/lib/queries/camp-years");
    vi.mocked(upsertCampYear).mockResolvedValueOnce({
      success: false,
      data: null,
      count: null,
      status: 500,
      statusText: "Internal Server Error",
      error: new PostgrestError({ message: "DB write failed", details: "", hint: "", code: "" }),
    });
    mockServiceFrom.mockImplementation(makeServiceFromMock(null));

    const result = await updateAttendanceResponse("profile-1", "attending");

    expect(result).toEqual({ success: false, error: "DB write failed" });
  });

  it("logs but does not fail when audit log insert errors", async () => {
    const { logError } = await import("@/lib/errors/logger");
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "member_camp_years") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { attendance_response: "undecided" }, error: null }),
              })),
            })),
          })),
        };
      }
      if (table === "profile_edit_logs") {
        return { insert: vi.fn().mockResolvedValue({ error: { message: "Audit write failed" } }) };
      }
      return {};
    });

    const result = await updateAttendanceResponse("profile-1", "attending");

    expect(result).toEqual(expect.objectContaining({ success: true }));
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Audit write failed" }),
      expect.objectContaining({ action: "updateAttendanceResponse.auditLog" }),
    );
  });
});

describe("updateProfileFull — additional branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maps transport_mode='unsure' to null in campYearFields (line 326 branch 59 arm 0)", async () => {
    const { upsertCampYear } = await import("@/lib/queries/camp-years");
    const mockSelectSingle = vi.fn().mockResolvedValue({
      data: { first_name: "Old" },
      error: null,
    });
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSelectSingle })) })),
          update: vi.fn(() => ({ eq: mockUpdateEq })),
        };
      }
      if (table === "profile_edit_logs") {
        return { insert: mockInsert };
      }
      return {};
    });

    const result = await updateProfileFull("profile-1", { first_name: "Same", transport_mode: "unsure" } as never);

    expect(result.success).toBe(true);
    expect(upsertCampYear).toHaveBeenCalledWith(
      expect.anything(),
      "profile-1",
      expect.any(Number),
      expect.objectContaining({ transport_mode: null }),
    );
  });

  it("skips profile_edit_logs insert when no fields changed (line 364 branch 79 arm 1)", async () => {
    // Set before to exactly match what updates will produce so changes is empty
    const sameData = {
      first_name: "Same",
      last_name: "Name",
      phone: null,
      playa_name: null,
      emergency_contact_name: null,
      emergency_contact_relationship: null,
      emergency_contact_phone: null,
      birthday: null,
      dietary_restrictions: [],
      other_allergies: null,
      has_epipen: false,
      tshirt_size: null,
      bio: null,
      referred_by_user_id: null,
      social_media: null,
      show_socials_in_directory: false,
      directory_name_display: "name",
      team_interests: [],
      home_city: null,
    };
    const mockSelectSingle = vi.fn().mockResolvedValue({ data: sameData, error: null });
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({ eq: vi.fn(() => ({ single: mockSelectSingle })) })),
          update: vi.fn(() => ({ eq: mockUpdateEq })),
        };
      }
      if (table === "profile_edit_logs") {
        return { insert: mockInsert };
      }
      return {};
    });

    const result = await updateProfileFull("profile-1", sameData as never);

    expect(result.success).toBe(true);
    expect(mockInsert).not.toHaveBeenCalled();
  });
});
