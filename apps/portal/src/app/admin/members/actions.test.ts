import { dbAdmin } from "@playa-os/db/client";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("./import-actions", () => ({
  sendInviteToMember: vi.fn().mockResolvedValue({ success: true }),
}));

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  addBreadcrumb: vi.fn(),
  captureMessage: vi.fn(),
}));

// Mock cache invalidation
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    adminProfiles: vi.fn(),
    memberProfile: vi.fn(),
    adminMemberDetail: vi.fn(),
  },
}));

// Mock contracts. Allowlist mirrors PROFILE_STATUSES in @playa-os/portal-data/contracts.
// so tests exercising real production transitions (e.g. pending → approved)
// don't short-circuit at the validation step before reaching the cap-gate logic.
vi.mock("@playa-os/portal-data/contracts", () => ({
  assertValidProfileStatus: vi.fn((status: string) => {
    const valid = [
      "registered",
      "pending",
      "invite_sent",
      "interview_scheduled",
      "interviewed",
      "approved",
      "waitlisted",
      "active",
      "rejected",
      "inactive",
      "suspended", // legacy, retained for the existing transition-rejection test
    ];
    if (!valid.includes(status)) {
      throw new Error(`Invalid profile status: ${status}`);
    }
  }),
  assertValidProfileTransition: vi.fn((from: string, to: string) => {
    if (from === "suspended" && to === "active") {
      throw new Error("Invalid transition from suspended to active");
    }
  }),
  PROFILE_ROLES: ["member", "admin", "super_admin"],
  isValidProfileRole: (role: string) => ["member", "admin", "super_admin"].includes(role),
  isAdminRole: (role: string | null | undefined) => role === "admin" || role === "super_admin",
}));

// Mock analytics
vi.mock("@playa-os/portal-data/analytics", () => ({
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
vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>, _opts?: unknown) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }),
}));

vi.mock("@playa-os/portal-infra/errors/helpers", () => ({
  requireAuth: vi.fn(() => Promise.resolve({ id: "admin-user-123" })),
  unwrapQuery: vi.fn((result: unknown, name: string) => {
    if (result === undefined || result === null) {
      throw new Error(`${name} not found`);
    }
    return result;
  }),
}));

// Mock logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
}));

// Mock camp years helper
const { mockGetCampYear, mockGetYearsAttended } = vi.hoisted(() => ({
  mockGetCampYear: vi.fn().mockResolvedValue(null),
  mockGetYearsAttended: vi.fn().mockResolvedValue([]),
}));
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  upsertCampYear: vi.fn().mockResolvedValue(undefined),
  getCampYear: (...args: unknown[]) => mockGetCampYear(...args),
  getYearsAttended: (...args: unknown[]) => mockGetYearsAttended(...args),
}));

// Mock main-event mirroring (playa-0i3qp.25). The later-edit test swaps in the real helper.
const { mockSyncMainEvent, mockLockRow } = vi.hoisted(() => ({
  mockSyncMainEvent: vi.fn().mockResolvedValue(undefined),
  mockLockRow: vi.fn(),
}));
const mockLockOrgKeyShare = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({ lockOrgKeyShare: mockLockOrgKeyShare }));

const { mockDeleteOrgProfile } = vi.hoisted(() => ({ mockDeleteOrgProfile: vi.fn() }));
vi.mock("@playa-os/portal-data/members/delete-profile", () => ({ deleteOrgProfile: mockDeleteOrgProfile }));
vi.mock("@playa-os/portal-data/members/main-event-sync", () => ({
  syncMainEventParticipation: (...args: unknown[]) => mockSyncMainEvent(...args),
  lockAnnualYearRow: (...args: unknown[]) => mockLockRow(...args),
}));

// Mock active-year helper. Default to year 0 (a deterministic sentinel) so tests
// that don't assert the year stay stable; the year-specific test overrides it.
vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: vi.fn().mockResolvedValue(0),
}));

// Mock plan limits
vi.mock("@playa-os/portal-data/gates/plan-limits", () => ({
  checkPlanLimit: vi.fn(),
  runWithCapGate: vi.fn(),
  runWithOrgLock: vi.fn(),
  // Pure predicates — preserve real behavior so callers' branch logic is testable.
  statusCountsAgainstMemberCap: (s: string) => s === "approved" || s === "active",
  statusCountsAgainstAdminCap: (s: string) => s === "approved" || s === "active",
}));

// Mock requireOrgContext / requireFullAdminContext (PLA-1057 uses full-admin for this file)
const mockRequireOrgContext = vi.fn();
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: (...args: unknown[]) => mockRequireOrgContext(...args),
  requireAdminContext: (...args: unknown[]) => mockRequireOrgContext(...args),
  requireFullAdminContext: (...args: unknown[]) => mockRequireOrgContext(...args),
}));

// Mock Drizzle db — shared factory so mockTx and the db mock don't duplicate structure.
// vi.hoisted runs before vi.mock, making these available inside the factory below.
const { mockFindFirst, mockFindMany, mockUpdate, mockDelete, mockInsert, mockTx } = vi.hoisted(() => {
  const mockFindFirst = vi.fn();
  const mockFindMany = vi.fn();
  const mockUpdate = vi.fn();
  const mockDelete = vi.fn();
  const mockInsert = vi.fn();

  // Distinct transaction object so tests fail if actions.ts uses the global db
  // instead of threading the locked tx through (which would defeat TOCTOU safety).
  const mockTx = {
    // lockMemberYear's pg_advisory_xact_lock.
    execute: async () => [],
    query: {
      profiles: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
      profileEditLogs: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
      memberCampYears: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
    update: (...args: unknown[]) => mockUpdate(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
    insert: (...args: unknown[]) => mockInsert(...args),
    select: () => ({ from: () => ({ where: () => ({ for: async (_strength: string) => [] }) }) }),
  };

  return { mockFindFirst, mockFindMany, mockUpdate, mockDelete, mockInsert, mockTx };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    ...mockTx,
    transaction: vi.fn(async (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)),
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: 0 }]),
      }),
    }),
  },
}));

// Mock Supabase Admin client
const mockCreateUser = vi.hoisted(() => vi.fn());
const mockDeleteUser = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    auth: {
      admin: {
        createUser: (...args: unknown[]) => mockCreateUser(...args),
        deleteUser: (...args: unknown[]) => mockDeleteUser(...args),
      },
    },
  })),
}));

import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { upsertCampYear } from "@playa-os/portal-data/queries/camp-years";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError } from "@playa-os/portal-infra/errors/errors";

import {
  deleteProfile,
  getProfileById,
  getProfileEditHistory,
  getProfiles,
  inviteUser,
  setBikeInterest,
  updateAdminRoles,
  updateProfile,
  updateProfileFull,
  updateProfileRole,
  updateProfileStatus,
} from "./actions";
import { sendInviteToMember } from "./import-actions";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function setupOrgContext(overrides: Record<string, unknown> = {}) {
  mockRequireOrgContext.mockResolvedValue({
    orgId: "org-1",
    userId: "admin-user-123",
    profileId: "admin-user-123",
    clerkUserId: "clerk-user-1",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
    ...overrides,
  });
}

function supabaseUser(id: string) {
  return { data: { user: { id } }, error: null };
}

function supabaseError(message: string) {
  return { data: { user: null }, error: { message } };
}

async function setupRoleUpdateMocks(callerRole: "admin" | "super_admin" = "super_admin") {
  vi.clearAllMocks();
  setupOrgContext({ role: callerRole });
  mockFindFirst.mockResolvedValue({ role: "member", status: "active", isDeveloper: false, clerkUserId: null });
  mockUpdate.mockReturnValue({
    set: vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    }),
  });
  const { runWithOrgLock } = await import("@playa-os/portal-data/gates/plan-limits");
  vi.mocked(runWithOrgLock).mockImplementation((_orgId, action) => action(mockTx as never));
}

// ---------------------------------------------------------------------------
// getProfiles
// ---------------------------------------------------------------------------
describe("getProfiles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupOrgContext();
  });

  it("rejects callers that fail requireAdminContext", async () => {
    mockRequireOrgContext.mockRejectedValueOnce(new (await import("@playa-os/portal-infra/errors")).ForbiddenError());

    await expect(getProfiles()).rejects.toBeInstanceOf((await import("@playa-os/portal-infra/errors")).ForbiddenError);
    expect(mockFindMany).not.toHaveBeenCalled();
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
    mockFindMany.mockResolvedValue(mockProfiles);

    const result = await getProfiles();

    expect(result.data).toEqual(mockProfiles);
  });

  it("returns empty array on error", async () => {
    mockFindMany.mockRejectedValue(new Error("Database error"));

    const result = await getProfiles();

    expect(result).toEqual({ data: [], total: 0 });
  });

  it("skips role filter when role is 'all'", async () => {
    mockFindMany.mockResolvedValue([]);

    await getProfiles({ role: "all" });

    expect(mockFindMany).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// updateProfileRole
// ---------------------------------------------------------------------------
describe("updateProfileRole", () => {
  beforeEach(async () => {
    await setupRoleUpdateMocks();
  });

  it("updates role successfully when authenticated", async () => {
    const result = await updateProfileRole("profile-1", "admin");

    expect(result.success).toBe(true);
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns error when database update fails", async () => {
    mockUpdate.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockRejectedValue(new Error("Update failed")),
      }),
    });

    const result = await updateProfileRole("profile-1", "admin");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Update failed");
  });

  it("rejects admin role assignment when plan limit reached", async () => {
    const { PlanLimitError } = await import("@playa-os/portal-infra/errors");
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(checkPlanLimit).mockRejectedValueOnce(
      new PlanLimitError({ limitName: "admins", currentCount: 1, maxAllowed: 1, planName: "Free" }),
    );

    const result = await updateProfileRole("profile-1", "admin");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Free plan allows 1 admin user");
  });

  it("skips plan check when demoting to member", async () => {
    const { runWithOrgLock } = await import("@playa-os/portal-data/gates/plan-limits");

    const result = await updateProfileRole("profile-1", "member");
    expect(runWithOrgLock).not.toHaveBeenCalled();
    expect(result.success).toBe(true);
  });

  it("returns NotFound when profile doesn't exist", async () => {
    mockFindFirst.mockResolvedValueOnce(undefined);

    const result = await updateProfileRole("ghost", "admin");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("not found");
  });

  it("skips admin-cap gate on admin → super_admin swap (count unchanged)", async () => {
    // Privilege check + lock read both need the current admin-tier row.
    mockFindFirst
      .mockResolvedValueOnce({ role: "admin", status: "active", isDeveloper: false })
      .mockResolvedValueOnce({ role: "admin", status: "active", isDeveloper: false });
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");

    const result = await updateProfileRole("profile-1", "super_admin");

    // runWithOrgLock is still called (target is admin-tier) but checkPlanLimit
    // must not fire because the profile is already in the admin tier.
    expect(checkPlanLimit).not.toHaveBeenCalled();
    expect(result.success).toBe(true);
  });

  it("skips admin-cap gate on super_admin → admin swap (count unchanged)", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ role: "super_admin", status: "active", isDeveloper: false })
      .mockResolvedValueOnce({ role: "super_admin", status: "active", isDeveloper: false });
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");

    const result = await updateProfileRole("profile-1", "admin");

    expect(checkPlanLimit).not.toHaveBeenCalled();
    expect(result.success).toBe(true);
  });

  it("fires admin-cap gate on member → admin (actual promotion)", async () => {
    // mockFindFirst returns { role: "member", status: "active" } from beforeEach
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");

    await updateProfileRole("profile-1", "admin");

    expect(checkPlanLimit).toHaveBeenCalledWith("org-1", "admins", mockTx);
  });

  it("skips admin-cap gate on pending member → admin (status doesn't count)", async () => {
    // Promoting a pending member to admin doesn't consume an admin slot —
    // countUsage("admins") filters by ADMIN_CAP_STATUSES, so pending is excluded.
    // Privilege check + lock both see pending member.
    mockFindFirst
      .mockResolvedValueOnce({ role: "member", status: "pending", isDeveloper: false })
      .mockResolvedValueOnce({ role: "member", status: "pending", isDeveloper: false });
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");

    const result = await updateProfileRole("profile-1", "admin");

    expect(checkPlanLimit).not.toHaveBeenCalled();
    expect(result.success).toBe(true);
  });

  it("blocks a plain admin from granting an admin role", async () => {
    await setupRoleUpdateMocks("admin");

    const result = await updateProfileRole("profile-1", "admin");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Only super admins can grant an admin role");
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("blocks a plain admin from granting super_admin", async () => {
    await setupRoleUpdateMocks("admin");

    const result = await updateProfileRole("profile-1", "super_admin");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Only super admins can grant an admin role");
  });

  it("blocks a plain admin from demoting another admin", async () => {
    await setupRoleUpdateMocks("admin");
    mockFindFirst.mockResolvedValue({ role: "admin", status: "active", isDeveloper: false });

    const result = await updateProfileRole("victim-admin", "member");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Only super admins can remove another admin's access");
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("lets a plain admin change a non-escalating role on a member", async () => {
    await setupRoleUpdateMocks("admin");
    mockFindFirst.mockResolvedValue({ role: "member", status: "active", isDeveloper: false });

    const result = await updateProfileRole("profile-1", "member");

    expect(result.success).toBe(true);
  });

  it("refuses when the target privilege lookup finds nothing", async () => {
    mockFindFirst.mockResolvedValueOnce(undefined);

    const result = await updateProfileRole("ghost", "member");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("not found");
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// updateProfileStatus
// ---------------------------------------------------------------------------
describe("updateProfileStatus", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    setupOrgContext();
    // Default: call through so the write action runs and error propagation is testable.
    const { runWithOrgLock } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(runWithOrgLock).mockImplementation((_orgId, action) => action(mockTx as never));
  });

  it("updates status successfully with valid transition", async () => {
    mockFindFirst.mockResolvedValue({ status: "pending" });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });

    const result = await updateProfileStatus("profile-1", "active");

    expect(result.success).toBe(true);
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns error for invalid status value", async () => {
    const result = await updateProfileStatus("profile-1", "nonexistent_status");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Invalid profile status: nonexistent_status");
  });

  it("returns error when profile not found", async () => {
    mockFindFirst.mockResolvedValue(undefined);

    const result = await updateProfileStatus("profile-1", "active");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("not found");
  });

  it("returns error for invalid status transition", async () => {
    mockFindFirst.mockResolvedValue({ status: "suspended" });

    const result = await updateProfileStatus("profile-1", "active");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Invalid transition from suspended to active");
  });

  it("fires member-cap gate on transitions where the count goes UP", async () => {
    // pending → approved: was-not-counted → now-counted, gate must fire.
    // (pending → active is not a valid production transition; pending must
    // go through approved first per PROFILE_TRANSITIONS.)
    mockFindFirst.mockResolvedValue({ status: "pending" });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    });
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");

    const result = await updateProfileStatus("profile-1", "approved");

    expect(result.success).toBe(true);
    expect(checkPlanLimit).toHaveBeenCalledWith("org-1", "members", expect.anything());
  });

  it("skips member-cap gate when source status already counts (active → approved)", async () => {
    // active → approved: both count, total is unchanged. Gate must NOT fire.
    // Asserts on result.success too so the test can't pass vacuously by
    // having the validator reject "approved" before the gate-skip branch runs.
    mockFindFirst.mockResolvedValue({ status: "active" });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    });
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");

    const result = await updateProfileStatus("profile-1", "approved");

    expect(result.success).toBe(true);
    // runWithOrgLock is called (target status counts) but checkPlanLimit
    // must not fire because the source also counts — count is unchanged.
    expect(checkPlanLimit).not.toHaveBeenCalled();
  });

  it("skips member-cap gate on demotion (active → inactive)", async () => {
    // Was counted, now isn't — count goes DOWN. Gate must NOT fire.
    mockFindFirst.mockResolvedValue({ status: "active" });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    });
    const { runWithOrgLock } = await import("@playa-os/portal-data/gates/plan-limits");

    const result = await updateProfileStatus("profile-1", "inactive");

    expect(result.success).toBe(true);
    // Target doesn't count → outer guard skips the lock entirely.
    expect(runWithOrgLock).not.toHaveBeenCalled();
  });

  it("rejects status promotion when member cap reached", async () => {
    // Closes the bypass: pending profile + cap-full org → invite skipped
    // the gate, this transition must catch it. Use pending → approved
    // since that's the real production transition path.
    mockFindFirst.mockResolvedValue({ status: "pending" });
    const { PlanLimitError } = await import("@playa-os/portal-infra/errors");
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(checkPlanLimit).mockRejectedValueOnce(
      new PlanLimitError({ limitName: "members", currentCount: 10, maxAllowed: 10, planName: "Free" }),
    );

    const result = await updateProfileStatus("profile-1", "approved");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Free plan allows 10 members");
  });

  it("fires admin-cap gate when admin-role profile transitions into a counted status", async () => {
    // Closes the portal bypass: invite admin with pending status (no cap),
    // then approve via portal — without this gate the admin cap is never checked.
    mockFindFirst.mockResolvedValue({ status: "pending", role: "admin" });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    });
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");

    const result = await updateProfileStatus("profile-1", "approved");

    expect(result.success).toBe(true);
    expect(checkPlanLimit).toHaveBeenCalledWith("org-1", "members", expect.anything());
    expect(checkPlanLimit).toHaveBeenCalledWith("org-1", "admins", expect.anything());
  });

  it("skips admin-cap gate when admin-role source status already counts", async () => {
    // active → approved: both counted, admin count is unchanged. Gate must not fire.
    mockFindFirst.mockResolvedValue({ status: "active", role: "admin" });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    });
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");

    const result = await updateProfileStatus("profile-1", "approved");

    expect(result.success).toBe(true);
    expect(checkPlanLimit).not.toHaveBeenCalledWith("org-1", "admins", expect.anything());
  });
});

// ---------------------------------------------------------------------------
// updateProfile (admin quick-edit)
// ---------------------------------------------------------------------------
describe("updateProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupOrgContext();
  });

  it("updates profile fields successfully", async () => {
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });

    const result = await updateProfile("profile-1", {
      first_name: "Jane",
      last_name: "Doe",
    });

    expect(result.success).toBe(true);
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns success when no fields to update", async () => {
    const result = await updateProfile("profile-1", {});

    expect(result.success).toBe(true);
  });

  it("returns error when database update fails", async () => {
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockRejectedValue(new Error("Update failed")),
      }),
    });

    const result = await updateProfile("profile-1", {
      first_name: "Jane",
    });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Update failed");
  });
});

// ---------------------------------------------------------------------------
// updateAdminRoles
// ---------------------------------------------------------------------------
describe("updateAdminRoles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupOrgContext();
  });

  it("updates admin roles successfully", async () => {
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });

    const result = await updateAdminRoles("profile-1", ["logistics", "finance"]);

    expect(result.success).toBe(true);
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// setBikeInterest
// ---------------------------------------------------------------------------
// The panel binds the rendered scope token; setBikeInterest re-authorizes it through the real
// writeRenderedScopeFields, so only the resolver and the shared participation writer are mocked.
const { mockResolveRenderedEventScope, mockWriteParticipation, mockReadEventParticipationFields } = vi.hoisted(() => ({
  mockResolveRenderedEventScope: vi.fn(),
  mockWriteParticipation: vi.fn(),
  mockReadEventParticipationFields: vi.fn(),
}));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: mockResolveRenderedEventScope }));
vi.mock("@playa-os/portal-data/participation/write", () => ({ writeParticipation: mockWriteParticipation }));
// The detail read goes through the member profile page's readers (scope-participation.ts); the
// year reader routes to mockGetCampYear so the annual assertions name the year read.
vi.mock("@playa-os/portal-data/participation/member-profile-read", () => ({
  readMemberEventParticipationFields: mockReadEventParticipationFields,
  readMemberYearParticipationFields: (ids: { orgId: string; profileId: string; year: number }) =>
    mockGetCampYear(ids.profileId, ids.year, ids.orgId),
}));

/** The rendered scope the invite, full edit and detail read re-authorize: the annual 2031 path. */
const ANNUAL_TOKEN = "annual:2031";
function useAnnualScope() {
  mockResolveRenderedEventScope.mockReset().mockResolvedValue({ kind: "annual", year: 2031 });
  mockWriteParticipation.mockReset().mockResolvedValue({ annualYear: 2031, event: { status: "skipped" } });
  mockReadEventParticipationFields.mockReset().mockResolvedValue(null);
}

describe("setBikeInterest", () => {
  const ACTOR = { orgId: "org-1", profileId: "admin-user-123", role: "admin" };
  const EVENT_A = { id: "event-a", name: "Event A", status: "published" };
  const written = {
    annualYear: null,
    event: { status: "written", eventId: "event-a", participationId: "part-1", created: false },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockLockRow.mockReset();
    mockSyncMainEvent.mockReset();
    mockResolveRenderedEventScope.mockReset().mockResolvedValue({ kind: "event", event: EVENT_A, year: 2026 });
    mockWriteParticipation.mockReset().mockResolvedValue(written);
    setupOrgContext();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("re-authorizes the rendered event token and writes only that event's participation", async () => {
    const result = await setBikeInterest("event-a", "profile-1", true, "ebike");

    expect(result).toEqual({ success: true, data: undefined });
    // Exactly (actor, token, operation): no options, so archived events stay refused (default write access).
    expect(mockResolveRenderedEventScope.mock.calls).toEqual([[ACTOR, "event-a", "manage"]]);
    expect(vi.mocked(dbAdmin.transaction)).toHaveBeenCalledOnce();
    expect(mockWriteParticipation).toHaveBeenCalledWith(
      mockTx,
      { orgId: "org-1", profileId: "profile-1", scope: { eventId: "event-a" } },
      { wantsBikeRental: true, bikeTypePreference: "ebike" },
      { create: false },
    );
    expect(invalidate.adminMemberDetail).toHaveBeenCalledWith("profile-1");
    // The clock-backed active year and the annual-only writer are never consulted.
    expect(getActiveCampYear).not.toHaveBeenCalled();
    expect(mockLockRow).not.toHaveBeenCalled();
    expect(mockSyncMainEvent).not.toHaveBeenCalled();
    expect(upsertCampYear).not.toHaveBeenCalled();
  });

  it("scopes a delegated admin (role member + adminRoles) as an organizer for the resolver", async () => {
    setupOrgContext({ role: "member", adminRoles: ["operations"] });

    await setBikeInterest("event-a", "profile-1", true, "pedal");

    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "admin-user-123", role: "admin" },
      "event-a",
      "manage",
    );
  });

  it("normalizes bikeTypePreference to null when declining, even if the caller passes one", async () => {
    await setBikeInterest("event-a", "profile-1", false, "ebike");

    const patch = mockWriteParticipation.mock.calls[0]?.[2];
    expect(patch).toEqual({ wantsBikeRental: false, bikeTypePreference: null });
  });

  it("passes only bike fields to the participation writer, never attendance or dates", async () => {
    await setBikeInterest("event-a", "profile-1", true, "ebike");

    const patch = mockWriteParticipation.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(Object.keys(patch).sort()).toEqual(["bikeTypePreference", "wantsBikeRental"]);
  });

  it("refuses a member with no participation in the event, without invalidating", async () => {
    mockWriteParticipation.mockResolvedValue({
      annualYear: null,
      event: { status: "skipped", reason: "no_participation", eventId: "event-a" },
    });

    const result = await setBikeInterest("event-a", "profile-1", true, "ebike");

    expect(result.success).toBe(false);
    expect(invalidate.adminMemberDetail).not.toHaveBeenCalled();
  });

  it("refuses an archived event with EVENT_READ_ONLY and writes nothing", async () => {
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
    mockResolveRenderedEventScope.mockRejectedValue(new EventReadOnlyError());

    const result = await setBikeInterest("event-a", "profile-1", true, "ebike");

    expect(result).toEqual({ success: false, error: EventReadOnlyError.MESSAGE });
    expect(mockResolveRenderedEventScope.mock.calls[0]).toHaveLength(3);
    expect(mockWriteParticipation).not.toHaveBeenCalled();
    expect(invalidate.adminMemberDetail).not.toHaveBeenCalled();
  });

  it("refuses a missing or stale token without writing", async () => {
    mockResolveRenderedEventScope.mockRejectedValue(new Error("Missing event scope"));

    const result = await setBikeInterest(undefined, "profile-1", true, "ebike");

    expect(result).toEqual({ success: false, error: "Missing event scope" });
    expect(mockWriteParticipation).not.toHaveBeenCalled();
  });

  it("writes the rendered annual year through the year-scope writer, never the clock year", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-15T12:00:00Z"));
    mockResolveRenderedEventScope.mockResolvedValue({ kind: "annual", year: 2026 });
    mockWriteParticipation.mockResolvedValue({
      annualYear: 2026,
      event: { status: "written", eventId: "event-2026", participationId: "part-1", created: false },
    });

    const result = await setBikeInterest("annual:2026", "profile-1", true, "pedal");

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(ACTOR, "annual:2026", "manage");
    // One transaction; writeParticipation's { year } scope takes the profile, member-year and
    // annual-row locks, upserts member_camp_years and mirrors onto the year's main event without
    // creating a participation, as writeBikeInterest did (participation/write.test.ts).
    expect(vi.mocked(dbAdmin.transaction)).toHaveBeenCalledOnce();
    expect(mockWriteParticipation).toHaveBeenCalledWith(
      mockTx,
      { orgId: "org-1", profileId: "profile-1", scope: { year: 2026 } },
      { wantsBikeRental: true, bikeTypePreference: "pedal" },
      { create: false },
    );
    expect(getActiveCampYear).not.toHaveBeenCalled();
    expect(invalidate.adminMemberDetail).toHaveBeenCalledWith("profile-1");
  });

  it("does not invalidate when the annual write fails", async () => {
    mockResolveRenderedEventScope.mockResolvedValue({ kind: "annual", year: 2026 });
    mockWriteParticipation.mockRejectedValue(new Error("DB error"));

    const result = await setBikeInterest("annual:2026", "profile-1", true, "ebike");

    expect(result).toEqual({ success: false, error: "DB error" });
    expect(invalidate.adminMemberDetail).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// inviteUser
// ---------------------------------------------------------------------------
describe("inviteUser", () => {
  beforeEach(() => {
    useAnnualScope();
    vi.clearAllMocks();
    setupOrgContext();
  });

  function makeFormData(overrides: Record<string, string> = {}) {
    const fd = new FormData();
    fd.set("first_name", overrides.first_name ?? "Jane");
    fd.set("last_name", overrides.last_name ?? "Doe");
    fd.set("email", overrides.email ?? "jane@test.com");
    fd.set("phone", overrides.phone ?? "555-1234");
    fd.set("role", overrides.role ?? "member");
    fd.set("status", overrides.status ?? "active");
    if (overrides.attending) {
      fd.set("attending", overrides.attending);
    }
    if (overrides.send_invite === "on") {
      fd.set("send_invite", "on");
    }
    return fd;
  }

  function mockProfileInsert(rows: { id: string }[] = [{ id: "profile-id" }]) {
    mockInsert.mockReturnValue({
      values: vi.fn().mockReturnValue({
        onConflictDoNothing: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue(rows),
        }),
      }),
    });
  }

  it("creates user successfully without sending invite", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseUser("new-user-1"));
    mockProfileInsert();

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData());

    expect(result.success).toBe(true);
    expect(mockCreateUser).toHaveBeenCalled();
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("blocks a plain admin from inviting someone as admin", async () => {
    setupOrgContext({ role: "admin" });

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData({ role: "admin" }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Only super admins can grant an admin role");
    expect(mockCreateUser).not.toHaveBeenCalled();
  });

  it("returns error when email already exists", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseError("User already registered"));

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("A user with this email already exists");
  });

  it("returns generic error for other create failures", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseError("Service unavailable"));

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Service unavailable");
  });

  it("calls checkPlanLimit('members') before Supabase write when status is active (PLA-390 gate)", async () => {
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    mockCreateUser.mockResolvedValueOnce(supabaseUser("u-1"));
    mockProfileInsert();

    await inviteUser(ANNUAL_TOKEN, makeFormData({ status: "active" }));

    expect(checkPlanLimit).toHaveBeenCalledWith(expect.any(String), "members");
  });

  it("skips checkPlanLimit when status is applicant (PLA-390 gate)", async () => {
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(checkPlanLimit).mockClear();
    mockCreateUser.mockResolvedValueOnce(supabaseUser("u-2"));
    mockProfileInsert();

    await inviteUser(ANNUAL_TOKEN, makeFormData({ status: "applicant" }));

    expect(checkPlanLimit).not.toHaveBeenCalled();
  });

  it("returns error and does not create Supabase user when at member cap (PLA-390 gate)", async () => {
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    const { PlanLimitError } = await import("@playa-os/portal-infra/errors");
    vi.mocked(checkPlanLimit).mockRejectedValueOnce(
      new PlanLimitError({ limitName: "members", currentCount: 10, maxAllowed: 10, planName: "Free" }),
    );

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData({ status: "active" }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Free plan allows 10 members");
    expect(mockCreateUser).not.toHaveBeenCalled();
  });

  it("upserts attendanceResponse when attending field is set", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseUser("u-att-1"));
    mockProfileInsert();

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData({ attending: "attending" }));

    expect(result.success).toBe(true);
    // The rendered annual year, re-authorized (playa-0i3qp.11.2.20), not the clock.
    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(expect.any(Object), ANNUAL_TOKEN, "manage");
    expect(upsertCampYear).toHaveBeenCalledWith(expect.any(String), 2031, expect.any(String), {
      attendanceResponse: "attending",
    });
  });

  it("refuses an attendance choice on an event before creating anything (.11.5.3 owns event lifecycle)", async () => {
    mockResolveRenderedEventScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2031 });

    const result = await inviteUser("event-a", makeFormData({ attending: "attending" }));

    expect(result).toEqual({
      success: false,
      error: "Attendance for an event is set when the member joins that event",
    });
    expect(mockCreateUser).not.toHaveBeenCalled();
    expect(upsertCampYear).not.toHaveBeenCalled();
  });

  it("does not resolve a scope when no attendance is chosen", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseUser("u-att-0"));
    mockProfileInsert();

    const result = await inviteUser(null, makeFormData());

    expect(result.success).toBe(true);
    expect(mockResolveRenderedEventScope).not.toHaveBeenCalled();
  });

  it("skips upsertCampYear when attending field is empty", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseUser("u-att-2"));
    mockProfileInsert();

    await inviteUser(ANNUAL_TOKEN, makeFormData());

    expect(upsertCampYear).not.toHaveBeenCalled();
  });

  it("returns success even when upsertCampYear throws (member already created)", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseUser("u-att-3"));
    mockProfileInsert();
    vi.mocked(upsertCampYear).mockRejectedValueOnce(new Error("DB error"));

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData({ attending: "not_attending" }));

    expect(result.success).toBe(true);
  });

  it("sends invite email when send_invite is checked", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseUser("u-inv-1"));
    mockProfileInsert();

    const fd = makeFormData();
    fd.set("send_invite", "on");
    const result = await inviteUser(ANNUAL_TOKEN, fd);

    expect(result.success).toBe(true);
    expect(sendInviteToMember).toHaveBeenCalledTimes(1);
  });

  it("skips invite email when send_invite is not checked", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseUser("u-inv-2"));
    mockProfileInsert();

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData());

    expect(result.success).toBe(true);
    expect(sendInviteToMember).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// updateProfileFull
// ---------------------------------------------------------------------------
describe("updateProfileFull", () => {
  beforeEach(() => {
    useAnnualScope();
    vi.clearAllMocks();
    setupOrgContext();
  });

  it("updates profile and logs changes via withErrorHandling", async () => {
    mockFindFirst.mockResolvedValue({ firstName: "Old", lastName: "Name" });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });
    mockInsert.mockReturnValue({
      values: vi.fn().mockResolvedValue(undefined),
    });

    const result = await updateProfileFull(ANNUAL_TOKEN, "profile-1", {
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

  it.each([
    ["a non-ISO date", { arrival_date: "2026-9-30" }, "Use a date in YYYY-MM-DD form"],
    [
      "an inverted pair",
      { arrival_date: "2026-09-01", departure_date: "2026-08-25" },
      "Arrival date must be on or before departure date",
    ],
  ])("refuses %s before reading or writing anything (playa-0i3qp.11.2.36)", async (_label, dates, message) => {
    const result = await updateProfileFull(ANNUAL_TOKEN, "profile-1", {
      first_name: "New",
      last_name: "Name",
      ...dates,
    } as never);

    expect(result).toEqual({ success: false, error: message });
    expect(mockFindFirst).not.toHaveBeenCalled();
    expect(mockResolveRenderedEventScope).not.toHaveBeenCalled();
    expect(mockWriteParticipation).not.toHaveBeenCalled();
    expect(upsertCampYear).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("accepts cleared (null) dates, which the admin save never parsed before", async () => {
    mockFindFirst.mockResolvedValue({ firstName: "Old", lastName: "Name" });
    mockUpdate.mockReturnValue({ set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }) });
    mockInsert.mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) });

    const result = await updateProfileFull(ANNUAL_TOKEN, "profile-1", {
      first_name: "New",
      last_name: "",
      arrival_date: null,
      departure_date: "",
    } as never);

    expect(result).toMatchObject({ success: true });
  });

  it("writes the rendered annual year, not the clock (playa-0i3qp.11.2.20)", async () => {
    mockFindFirst.mockResolvedValue({ firstName: "Old", lastName: "Name" });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    });
    mockInsert.mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) });

    await updateProfileFull(ANNUAL_TOKEN, "profile-1", { first_name: "New", last_name: "Name" } as never);

    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: expect.any(String), role: expect.any(String) },
      ANNUAL_TOKEN,
      "manage",
    );
    expect(mockWriteParticipation).toHaveBeenCalledWith(
      mockTx,
      { orgId: "org-1", profileId: "profile-1", scope: { year: 2031 } },
      expect.objectContaining({ arrivalDate: null, wantsBikeRental: false }),
      { create: false },
    );
  });

  it("writes event A's participation for an event token and never creates one", async () => {
    mockResolveRenderedEventScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2031 });
    mockWriteParticipation.mockResolvedValue({
      annualYear: null,
      event: { status: "written", eventId: "event-a", participationId: "part-1", created: false },
    });
    mockFindFirst.mockResolvedValue({ firstName: "Old", lastName: "Name" });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    });
    mockInsert.mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) });

    const result = await updateProfileFull("event-a", "profile-1", { first_name: "New", last_name: "Name" } as never);

    expect(result).toMatchObject({ success: true });
    expect(mockWriteParticipation).toHaveBeenCalledWith(
      mockTx,
      { orgId: "org-1", profileId: "profile-1", scope: { eventId: "event-a" } },
      expect.any(Object),
      { create: false },
    );
    expect(upsertCampYear).not.toHaveBeenCalled();
  });

  it("refuses a member with no participation in event A and writes no edit log", async () => {
    mockResolveRenderedEventScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2031 });
    mockWriteParticipation.mockResolvedValue({ annualYear: null, event: { status: "skipped" } });
    mockFindFirst.mockResolvedValue({ firstName: "Old", lastName: "Name" });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    });

    const result = await updateProfileFull("event-a", "profile-1", { first_name: "New", last_name: "Name" } as never);

    expect(result).toMatchObject({ success: false });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("writes the profile row and the participation in one transaction", async () => {
    // These are one logical edit split across `profiles` and the participation. Before this,
    // they were two bare dbAdmin writes: a failure after the first left half the admin's edit
    // persisted while the action reported an error. Same defect the leader path had (#1597).
    mockFindFirst.mockResolvedValue({ firstName: "Old", lastName: "Name" });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
    });
    mockInsert.mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) });

    await updateProfileFull(ANNUAL_TOKEN, "profile-1", { first_name: "New", last_name: "Name" } as never);

    const { dbAdmin } = await import("@playa-os/db/client");
    expect(vi.mocked(dbAdmin.transaction)).toHaveBeenCalledOnce();
    // mockTx is deliberately distinct from the global client, so passing anything else here
    // means the write escaped the transaction.
    expect(mockWriteParticipation.mock.calls[0]?.[0]).toBe(mockTx);
    // The org first, in the same transaction, before the profile update (lock lattice).
    expect(mockLockOrgKeyShare).toHaveBeenCalledWith(mockTx, expect.any(String));
    expect(mockLockOrgKeyShare.mock.invocationCallOrder[0]).toBeLessThan(mockUpdate.mock.invocationCallOrder[0]);
    expect(mockUpdate.mock.invocationCallOrder[0]).toBeLessThan(mockWriteParticipation.mock.invocationCallOrder[0]);
  });

  it("returns error when update fails", async () => {
    mockFindFirst.mockResolvedValue({ firstName: "Old", lastName: "Name" });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockRejectedValue(new Error("Constraint violation")),
      }),
    });

    const result = await updateProfileFull(ANNUAL_TOKEN, "profile-1", {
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
    setupOrgContext();
  });

  it("returns formatted history with editor names", async () => {
    const mockLogs = [
      {
        id: "log-1",
        editorUserId: "editor-1",
        changes: { first_name: { from: "Old", to: "New" } },
        createdAt: "2026-01-01T00:00:00Z",
      },
    ];

    const mockEditors = [{ id: "editor-1", name: "Editor One" }];

    // First call returns logs, second returns editors
    mockFindMany.mockResolvedValueOnce(mockLogs).mockResolvedValueOnce(mockEditors);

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
    mockFindMany.mockResolvedValue([]);

    const result = await getProfileEditHistory("profile-1");

    expect(result).toEqual([]);
  });

  it("returns empty array on database error", async () => {
    mockFindMany.mockRejectedValue(new Error("DB error"));

    const result = await getProfileEditHistory("profile-1");

    expect(result).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// getProfileById
// ---------------------------------------------------------------------------
describe("getProfileById", () => {
  beforeEach(() => {
    useAnnualScope();
    vi.clearAllMocks();
    setupOrgContext();
    mockGetCampYear.mockResolvedValue(null);
    mockGetYearsAttended.mockResolvedValue([]);
  });

  it("returns profile when authenticated", async () => {
    const mockProfile = {
      id: "profile-1",
      name: "Jane Doe",
      role: "member",
    };
    mockFindFirst.mockResolvedValue(mockProfile);

    const result = await getProfileById(ANNUAL_TOKEN, "profile-1");

    expect(result).toEqual(
      expect.objectContaining({
        id: "profile-1",
        name: "Jane Doe",
        role: "member",
        is_attending_this_year: false,
        years_attended: [],
      }),
    );
  });

  it("returns null when profile not found", async () => {
    mockFindFirst.mockResolvedValue(undefined);

    const result = await getProfileById(ANNUAL_TOKEN, "profile-1");

    expect(result).toBeNull();
  });

  it("returns null on database error", async () => {
    mockFindFirst.mockRejectedValue(new Error("Not found"));

    const result = await getProfileById(ANNUAL_TOKEN, "profile-1");

    expect(result).toBeNull();
  });

  it("still returns the profile when camp-year lookup fails", async () => {
    mockFindFirst.mockResolvedValue({ id: "profile-1", name: "Jane Doe", role: "member" });
    mockGetCampYear.mockRejectedValueOnce(new Error("camp year timeout"));

    const result = await getProfileById(ANNUAL_TOKEN, "profile-1");

    expect(result).toEqual(
      expect.objectContaining({ id: "profile-1", name: "Jane Doe", is_attending_this_year: false, years_attended: [] }),
    );
  });

  it("still returns the profile when the participation read fails", async () => {
    mockFindFirst.mockResolvedValue({ id: "profile-1", name: "Jane Doe", role: "member" });
    mockGetCampYear.mockRejectedValueOnce(new Error("camp year timeout"));

    const result = await getProfileById(ANNUAL_TOKEN, "profile-1");

    expect(result).toEqual(
      expect.objectContaining({ id: "profile-1", name: "Jane Doe", is_attending_this_year: false, years_attended: [] }),
    );
  });

  it("maps camelCase camp-year keys so ProfileForm sees snake_case values", async () => {
    const { profileToFormData } = await import("@/app/member/profile/profile-transforms");
    mockFindFirst.mockResolvedValue({
      id: "profile-1",
      firstName: "Jane",
      lastName: "Doe",
      name: "Jane Doe",
      role: "member",
    });
    mockGetCampYear.mockResolvedValueOnce({
      wantsBikeRental: true,
      arrivalDate: "2026-08-24",
      bikeTypePreference: "pedal",
    });

    const result = await getProfileById(ANNUAL_TOKEN, "profile-1");
    expect(result).not.toBeNull();
    const formData = profileToFormData(result as Parameters<typeof profileToFormData>[0]);

    expect(formData.wants_bike_rental).toBe(true);
    expect(formData.arrival_date).toBe("2026-08-24");
    expect(formData.bike_type_preference).toBe("pedal");
    expect(result).not.toHaveProperty("wantsBikeRental");
    expect(mockGetCampYear).toHaveBeenCalledWith("profile-1", 2031, "org-1");
  });

  it("reads event A's participation for an event token, with read access (playa-0i3qp.11.2.20)", async () => {
    mockResolveRenderedEventScope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2031 });
    mockReadEventParticipationFields.mockResolvedValueOnce({ arrivalDate: "2031-08-20", wantsBikeRental: true });
    mockFindFirst.mockResolvedValue({ id: "profile-1", firstName: "Jane", role: "member" });

    const result = await getProfileById("event-a", "profile-1");

    expect(mockResolveRenderedEventScope).toHaveBeenCalledWith(expect.any(Object), "event-a", "manage", {
      access: "read",
    });
    expect(mockReadEventParticipationFields).toHaveBeenCalledWith(
      { orgId: "org-1", eventId: "event-a", profileId: "profile-1" },
      2031,
    );
    expect(mockGetCampYear).not.toHaveBeenCalled();
    expect(result).toMatchObject({ arrival_date: "2031-08-20", wants_bike_rental: true });
  });

  it("reads no participation without a rendered scope", async () => {
    mockFindFirst.mockResolvedValue({ id: "profile-1", firstName: "Jane", role: "member" });

    const result = await getProfileById(null, "profile-1");

    expect(mockResolveRenderedEventScope).not.toHaveBeenCalled();
    expect(mockGetCampYear).not.toHaveBeenCalled();
    expect(result).toMatchObject({ id: "profile-1", is_attending_this_year: false });
  });
});

// ---------------------------------------------------------------------------
// getProfiles — additional branch coverage
// ---------------------------------------------------------------------------
describe("getProfiles — additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupOrgContext();
  });

  it("applies status filter when status is not 'all'", async () => {
    mockFindMany.mockResolvedValue([]);

    const result = await getProfiles({ status: "active" });

    expect(result.data).toEqual([]);
    expect(mockFindMany).toHaveBeenCalled();
  });

  it("skips status filter when status is 'all'", async () => {
    mockFindMany.mockResolvedValue([]);

    const result = await getProfiles({ status: "all" });

    expect(result.data).toEqual([]);
  });

  it("applies search filter with name/email ilike", async () => {
    mockFindMany.mockResolvedValue([]);

    const result = await getProfiles({ search: "jane" });

    expect(result.data).toEqual([]);
    expect(mockFindMany).toHaveBeenCalled();
  });

  it("applies role filter when not 'all'", async () => {
    mockFindMany.mockResolvedValue([]);

    const result = await getProfiles({ role: "admin" });

    expect(result.data).toEqual([]);
  });

  it("uses custom page and pageSize", async () => {
    mockFindMany.mockResolvedValue([]);

    const result = await getProfiles({ page: 2, pageSize: 10 });

    expect(result.data).toEqual([]);
    expect(mockFindMany).toHaveBeenCalled();
  });

  it("returns total from count query", async () => {
    const { dbAdmin } = await import("@playa-os/db/client");
    vi.mocked(dbAdmin.select).mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: 42 }]),
      }),
    } as never);
    mockFindMany.mockResolvedValue([{ id: "p1" }]);

    const result = await getProfiles();

    expect(result.total).toBe(42);
  });
});

// ---------------------------------------------------------------------------
// updateProfileRole — additional branches
// ---------------------------------------------------------------------------
describe("updateProfileRole — additional branches", () => {
  beforeEach(async () => {
    await setupRoleUpdateMocks();
  });

  it("checks plan limit for super_admin role", async () => {
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");

    await updateProfileRole("profile-1", "super_admin");

    expect(checkPlanLimit).toHaveBeenCalledWith("org-1", "admins", mockTx);
  });

  it("rejects applicant role assignment from members admin", async () => {
    const { runWithOrgLock } = await import("@playa-os/portal-data/gates/plan-limits");

    const result = await updateProfileRole("profile-1", "applicant");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Invalid role");
    expect(runWithOrgLock).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// updateProfile — additional branches
// ---------------------------------------------------------------------------
describe("updateProfile — additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupOrgContext();
  });

  it("updates only phone field", async () => {
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });

    const result = await updateProfile("profile-1", { phone: "555-9999" });

    expect(result.success).toBe(true);
    expect(mockUpdate).toHaveBeenCalled();
  });

  it("updates only first_name field", async () => {
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });

    const result = await updateProfile("profile-1", { first_name: "Updated" });

    expect(result.success).toBe(true);
  });

  it("updates only last_name field", async () => {
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });

    const result = await updateProfile("profile-1", { last_name: "Updated" });

    expect(result.success).toBe(true);
  });

  it("updates phone to null", async () => {
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });

    const result = await updateProfile("profile-1", { phone: null });

    expect(result.success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// inviteUser — additional branches
// ---------------------------------------------------------------------------
describe("inviteUser — additional branches", () => {
  beforeEach(() => {
    useAnnualScope();
    vi.clearAllMocks();
    setupOrgContext();
  });

  function makeFormData(overrides: Record<string, string> = {}) {
    const fd = new FormData();
    fd.set("first_name", overrides.first_name ?? "Jane");
    fd.set("last_name", overrides.last_name ?? "Doe");
    fd.set("email", overrides.email ?? "jane@test.com");
    fd.set("phone", overrides.phone ?? "555-1234");
    fd.set("role", overrides.role ?? "member");
    fd.set("status", overrides.status ?? "active");
    return fd;
  }

  function mockProfileInsert(rows: { id: string }[] = [{ id: "profile-id" }]) {
    mockInsert.mockReturnValue({
      values: vi.fn().mockReturnValue({
        onConflictDoNothing: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue(rows),
        }),
      }),
    });
  }

  function mockProfileInsertError(error: Error) {
    mockInsert.mockReturnValue({
      values: vi.fn().mockReturnValue({
        onConflictDoNothing: vi.fn().mockReturnValue({
          returning: vi.fn().mockRejectedValue(error),
        }),
      }),
    });
  }

  it("cleans up Supabase user when DB insert fails", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseUser("supabase-new-1"));
    mockProfileInsertError(new Error("DB insert failed"));
    mockDeleteUser.mockResolvedValueOnce({ data: {}, error: null });

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("DB insert failed");
    expect(mockDeleteUser).toHaveBeenCalledWith("supabase-new-1");
  });

  it("handles Supabase cleanup failure gracefully when DB insert fails", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseUser("supabase-new-2"));
    mockProfileInsertError(new Error("DB insert failed"));
    mockDeleteUser.mockResolvedValueOnce(supabaseError("Supabase cleanup also failed"));

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData());

    // Should still return the original DB error, not the cleanup error
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("DB insert failed");
  });

  it("cleans up Supabase user when profile insert is skipped by conflict", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseUser("supabase-new-conflict"));
    mockProfileInsert([]);
    mockDeleteUser.mockResolvedValueOnce({ data: {}, error: null });

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("A profile with this email or referral code already exists");
    expect(mockDeleteUser).toHaveBeenCalledWith("supabase-new-conflict");
  });

  it("handles Supabase error with fallback message", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseError("Something went wrong"));

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Something went wrong");
  });

  it("handles Supabase missing user response", async () => {
    mockCreateUser.mockResolvedValueOnce({ data: { user: null }, error: null });

    const result = await inviteUser(ANNUAL_TOKEN, makeFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to create user");
  });

  it("creates user with virgin_burner flag set", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseUser("supabase-new-3"));
    mockProfileInsert();

    const fd = makeFormData();
    fd.set("virgin_burner", "on");
    const result = await inviteUser(ANNUAL_TOKEN, fd);

    expect(result.success).toBe(true);
  });

  it("creates user with empty phone field", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseUser("supabase-new-4"));
    mockProfileInsert();

    const fd = makeFormData({ phone: "" });
    const result = await inviteUser(ANNUAL_TOKEN, fd);

    expect(result.success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// updateProfileFull — additional branches
// ---------------------------------------------------------------------------
describe("updateProfileFull — additional branches", () => {
  beforeEach(() => {
    useAnnualScope();
    vi.clearAllMocks();
    setupOrgContext();
  });

  it("skips audit log when before profile is not found", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });

    const result = await updateProfileFull(ANNUAL_TOKEN, "profile-1", {
      first_name: "New",
      last_name: "Name",
    } as never);

    expect(result.success).toBe(true);
    // Insert should not be called for audit log
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("skips audit log when no changes detected", async () => {
    mockFindFirst.mockResolvedValue({
      firstName: "Same",
      lastName: "Name",
      phone: null,
      playaName: null,
      emergencyContactName: null,
      emergencyContactRelationship: null,
      emergencyContactPhone: null,
      birthday: null,
      dietaryRestrictions: [],
      otherAllergies: null,
      hasEpipen: false,
      tshirtSize: null,
      bio: null,
      referredByUserId: null,
      socialMedia: null,
      showSocialsInDirectory: false,
      directoryNameDisplay: "name",
      teamInterests: [],
      homeCity: null,
    });
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });

    const result = await updateProfileFull(ANNUAL_TOKEN, "profile-1", {
      first_name: "Same",
      last_name: "Name",
    } as never);

    expect(result.success).toBe(true);
    // No audit log insert because no fields changed
    expect(mockInsert).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// getProfileEditHistory — additional branches
// ---------------------------------------------------------------------------
describe("getProfileEditHistory — additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupOrgContext();
  });

  it("returns 'Unknown' for editor not in editor map", async () => {
    const mockLogs = [
      {
        id: "log-1",
        editorUserId: "unknown-editor",
        changes: { first_name: { from: "Old", to: "New" } },
        createdAt: "2026-01-01T00:00:00Z",
      },
    ];

    // First call returns logs, second returns empty editors list
    mockFindMany.mockResolvedValueOnce(mockLogs).mockResolvedValueOnce([]);

    const result = await getProfileEditHistory("profile-1");

    expect(result).toEqual([
      {
        id: "log-1",
        editorName: "Unknown",
        changes: { first_name: { from: "Old", to: "New" } },
        createdAt: "2026-01-01T00:00:00Z",
      },
    ]);
  });

  it("returns 'Unknown' when editor name is null", async () => {
    const mockLogs = [
      {
        id: "log-2",
        editorUserId: "editor-null-name",
        changes: { phone: { from: null, to: "555" } },
        createdAt: "2026-02-01T00:00:00Z",
      },
    ];

    mockFindMany.mockResolvedValueOnce(mockLogs).mockResolvedValueOnce([{ id: "editor-null-name", name: null }]);

    const result = await getProfileEditHistory("profile-1");

    expect(result[0].editorName).toBe("Unknown");
  });
});

// ---------------------------------------------------------------------------
// deleteProfile
// ---------------------------------------------------------------------------
describe("deleteProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupOrgContext();
    mockDeleteOrgProfile.mockReset().mockResolvedValue(undefined);
  });

  it("returns the conflict when a referral lands while the profile is being deleted", async () => {
    mockFindFirst.mockResolvedValue({ email: "test@example.com", supabaseUserId: "supabase-user-1" });
    mockDeleteOrgProfile.mockRejectedValueOnce(new ConflictError("A member was referred by this profile"));

    const result = await deleteProfile("profile-1");

    expect(result.success).toBe(false);
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("deletes profile and related records successfully", async () => {
    mockFindFirst.mockResolvedValue({ email: "test@example.com", supabaseUserId: "supabase-user-1" });
    mockDelete.mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    });
    mockDeleteUser.mockResolvedValueOnce({ data: {}, error: null });

    const result = await deleteProfile("profile-1");

    expect(result.success).toBe(true);
    expect(mockDeleteUser).toHaveBeenCalledWith("supabase-user-1");
    expect(invalidate.adminProfiles).toHaveBeenCalled();
    // The row work (locks, then applications, shift signups, profile) is portal-data's.
    expect(mockDeleteOrgProfile).toHaveBeenCalledWith(expect.anything(), "org-1", "profile-1");
  });

  it("logs Supabase user deletion failure after deleting profile rows", async () => {
    mockFindFirst.mockResolvedValue({ email: "test@example.com", supabaseUserId: "supabase-user-1" });
    mockDelete.mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    });
    mockDeleteUser.mockResolvedValueOnce(supabaseError("Cannot delete user"));

    const result = await deleteProfile("profile-1");

    expect(result.success).toBe(true);
    expect(mockDeleteOrgProfile).toHaveBeenCalledTimes(1);
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("continues when linked Supabase user is already missing", async () => {
    mockFindFirst.mockResolvedValue({ email: "test@example.com", supabaseUserId: "supabase-user-1" });
    mockDelete.mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    });
    mockDeleteUser.mockResolvedValueOnce(supabaseError("User not found"));

    const result = await deleteProfile("profile-1");

    expect(result.success).toBe(true);
    expect(mockDeleteOrgProfile).toHaveBeenCalledTimes(1);
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("deletes profile directly when no Supabase user is linked", async () => {
    mockFindFirst.mockResolvedValue({ email: "imported@example.com", supabaseUserId: null });
    mockDelete.mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    });

    const result = await deleteProfile("profile-1");

    expect(result.success).toBe(true);
    expect(mockDeleteUser).not.toHaveBeenCalled();
    expect(mockDeleteOrgProfile).toHaveBeenCalledTimes(1);
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("deletes profile when profile not found (null)", async () => {
    mockFindFirst.mockResolvedValue(null);
    mockDelete.mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    });

    const result = await deleteProfile("profile-1");

    expect(result.success).toBe(true);
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("handles Resend cleanup when RESEND_API_KEY is set", async () => {
    const originalEnv = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = "test-key";

    mockFindFirst.mockResolvedValue({ email: "test@example.com", supabaseUserId: "supabase-user-1" });
    mockDelete.mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    });
    mockDeleteUser.mockResolvedValueOnce({ data: {}, error: null });

    // Mock the dynamic import for resend
    vi.doMock("@playa-os/portal-data/email/resend-client", () => ({
      enqueueResendFireAndForget: vi.fn(),
      getResend: vi.fn(() => ({
        contacts: { remove: vi.fn() },
      })),
    }));

    const result = await deleteProfile("profile-1");

    expect(result.success).toBe(true);

    process.env.RESEND_API_KEY = originalEnv;
  });

  it("skips Resend cleanup when no email on profile", async () => {
    mockFindFirst.mockResolvedValue({ email: null, supabaseUserId: "supabase-user-1" });
    mockDelete.mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    });
    mockDeleteUser.mockResolvedValueOnce({ data: {}, error: null });

    const result = await deleteProfile("profile-1");

    expect(result.success).toBe(true);
  });
});

it("shares normalized literal search SQL between member rows and count", async () => {
  vi.clearAllMocks();
  setupOrgContext();
  const countWhere = vi.fn().mockResolvedValue([{ count: 0 }]);
  vi.mocked(dbAdmin.select).mockReturnValue({ from: () => ({ where: countWhere }) } as never);
  mockFindMany.mockResolvedValue([]);
  await getProfiles({ search: "  Jo%_  ", role: "admin", status: "active", page: 2, pageSize: 10 });
  const args = mockFindMany.mock.calls.at(-1)?.[0];
  const query = new PgDialect().sqlToQuery(args.where);
  expect(query.sql).toContain("word_similarity");
  expect(query.sql).toContain('"profiles"."org_id"');
  expect(query.params).toContain("%Jo\\%\\_%");
  expect(args.limit).toBe(10);
  expect(args.offset).toBe(20);
  expect(countWhere.mock.calls[0][0]).toBe(args.where);
});
