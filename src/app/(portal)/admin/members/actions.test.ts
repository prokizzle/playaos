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
vi.mock("@/lib/contracts", () => ({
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
}));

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
  logInfo: vi.fn(),
}));

// Mock camp years helper
vi.mock("@/lib/queries/camp-years", () => ({
  upsertCampYear: vi.fn().mockResolvedValue({ error: null }),
}));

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

import {
  deleteProfile,
  getProfileById,
  getProfileEditHistory,
  getProfiles,
  inviteUser,
  updateAdminRoles,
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

    expect(mockOr).toHaveBeenCalledWith("name.ilike.%alice%,email.ilike.%alice%");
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

  it("returns error when not authenticated", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
    });

    const result = await updateProfileRole("profile-1", "admin");

    expect(result).toEqual({ error: "Not authenticated" });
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

  it("returns error when not authenticated", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
    });

    const result = await updateProfileStatus("profile-1", "active");

    expect(result).toEqual({ error: "Not authenticated" });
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
    expect(mockServiceFrom).not.toHaveBeenCalled();
  });

  it("returns error when not authenticated", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
    });

    const result = await updateProfile("profile-1", {
      first_name: "Jane",
    });

    expect(result).toEqual({ error: "Not authenticated" });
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

    const result = await updateAdminRoles("profile-1", ["logistics", "finance"]);

    expect(result).toEqual({ success: true });
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns error when not authenticated", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
    });

    const result = await updateAdminRoles("profile-1", ["logistics"]);

    expect(result).toEqual({ error: "Not authenticated" });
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

  it("returns error when not authenticated", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
    });

    const result = await inviteUser(makeFormData());

    expect(result).toEqual({ error: "Not authenticated" });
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

  it("returns empty array when not authenticated", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
    });

    const result = await getProfileEditHistory("profile-1");

    expect(result).toEqual([]);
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

  it("returns empty array on database error", async () => {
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

    const result = await getProfileEditHistory("profile-1");

    expect(result).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// getProfileById
// ---------------------------------------------------------------------------
describe("getProfileById", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null when not authenticated", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
    });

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

    const mockDeleteEq = vi.fn().mockResolvedValue({ error: null });
    const mockSelectEq = vi.fn().mockReturnValue({
      single: vi.fn().mockResolvedValue({ data: { email: "test@example.com" }, error: null }),
    });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({ eq: mockSelectEq })),
          delete: vi.fn(() => ({ eq: mockDeleteEq })),
        };
      }
      return { delete: vi.fn(() => ({ eq: mockDeleteEq })) };
    });
    mockServiceAuth.admin.deleteUser.mockResolvedValue({
      error: null,
    });

    const result = await deleteProfile("profile-1");

    expect(result).toEqual({ success: true });
    // Verify cascade deletes were called for applications and shift_signups
    expect(mockServiceFrom).toHaveBeenCalledWith("applications");
    expect(mockServiceFrom).toHaveBeenCalledWith("shift_signups");
    expect(mockServiceAuth.admin.deleteUser).toHaveBeenCalledWith("profile-1");
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns error when not authenticated", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
    });

    const result = await deleteProfile("profile-1");

    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("returns error when auth user deletion fails", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1" } },
    });
    const mockDeleteEq = vi.fn().mockResolvedValue({ error: null });
    const mockSelectEq = vi.fn().mockReturnValue({
      single: vi.fn().mockResolvedValue({ data: { email: "test@example.com" }, error: null }),
    });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({ eq: mockSelectEq })),
          delete: vi.fn(() => ({ eq: mockDeleteEq })),
        };
      }
      return { delete: vi.fn(() => ({ eq: mockDeleteEq })) };
    });
    mockServiceAuth.admin.deleteUser.mockResolvedValue({
      error: { message: "Cannot delete user" },
    });

    const result = await deleteProfile("profile-1");

    expect(result).toEqual({ error: "Cannot delete user" });
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });
});
