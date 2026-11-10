import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));

// Mock cache invalidation
vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminProfiles: vi.fn(),
    adminAccounts: vi.fn(),
    adminApplications: vi.fn(),
  },
}));

// Mock error handler — executes the fn and wraps in Result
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
  unwrapMutation: vi.fn((result: { error: unknown }) => {
    if (result.error) throw result.error;
  }),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

// Top-level mock function references
const mockServiceFrom = vi.fn();
const mockServiceRpc = vi.fn();
const mockServiceAuth = {
  admin: {
    getUserById: vi.fn(),
    deleteUser: vi.fn(),
  },
};

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: mockServiceFrom,
    rpc: mockServiceRpc,
    auth: mockServiceAuth,
  })),
}));

import { invalidate } from "@/lib/cache";
import { logError, logInfo } from "@/lib/errors/logger";

import {
  deleteProfiles,
  detectDuplicates,
  dismissDuplicate,
  getNeedsAttention,
  getOrphans,
  mergeAccounts,
  promoteToActive,
} from "./actions";

// ── Helpers ──────────────────────────────────────────────

interface MockChain {
  select: Mock;
  eq: Mock;
  neq: Mock;
  in: Mock;
  order: Mock;
  single: Mock;
  delete: Mock;
  insert: Mock;
  update: Mock;
  upsert: Mock;
  then: (resolve: (val: unknown) => void) => Promise<void>;
}

function mockChain(resolvedValue: { data: unknown; error: unknown }) {
  const chain: MockChain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    single: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
    // biome-ignore lint/suspicious/noThenProperty: mock Supabase thenable chain
    then: (resolve: (val: unknown) => void) => Promise.resolve(resolvedValue).then(resolve),
  };
  Object.assign(chain, Promise.resolve(resolvedValue));
  return chain;
}

/** Sets up the verifyAdmin mock to succeed (profile with role "admin") */
function _setupAdminVerify() {
  // verifyAdmin calls: supabase.from("profiles").select("role").eq("id", userId).single()
  // We need mockServiceFrom to return the admin profile for the "profiles" table on the first call
  // But many tests also use "profiles" for other queries, so we use mockImplementation per-test.
}

/** Standard admin profile chain for verifyAdmin */
function adminProfileChain() {
  return mockChain({ data: { role: "admin" }, error: null });
}

/** Build a from() implementation that routes by table name */
function _mockFromRouter(routes: Partial<Record<string, ReturnType<typeof mockChain>>>) {
  // Default: verifyAdmin profiles check
  return (table: string) => {
    if (routes[table]) return routes[table];
    return mockChain({ data: null, error: null });
  };
}

// ── mergeAccounts ────────────────────────────────────────

describe("mergeAccounts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when merging account into itself", async () => {
    const result = await mergeAccounts("id1", "id1");

    expect(result).toEqual({
      success: false,
      error: "Cannot merge an account into itself",
    });
  });

  it("merges accounts successfully — transfers identities, deletes apps, deletes user, logs audit", async () => {
    // verifyAdmin
    const profilesChain = mockChain({ data: { role: "admin" }, error: null });
    // delete draft applications
    const appsDeleteChain = mockChain({ data: null, error: null });
    // audit log insert
    const auditChain = mockChain({ data: null, error: null });

    let _profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        _profilesCallCount++;
        return profilesChain;
      }
      if (table === "applications") return appsDeleteChain;
      if (table === "account_merge_logs") return auditChain;
      return mockChain({ data: null, error: null });
    });

    mockServiceAuth.admin.getUserById
      .mockResolvedValueOnce({ data: { user: { id: "primary-1", email: "primary@test.com" } } })
      .mockResolvedValueOnce({
        data: { user: { id: "dup-1", email: "dup@test.com", app_metadata: { provider: "google" } } },
      });

    mockServiceRpc.mockResolvedValue({ error: null });
    mockServiceAuth.admin.deleteUser.mockResolvedValue({ error: null });

    const result = await mergeAccounts("primary-1", "dup-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockServiceRpc).toHaveBeenCalledWith("transfer_auth_identities", {
      source_user_id: "dup-1",
      target_user_id: "primary-1",
    });
    expect(mockServiceAuth.admin.deleteUser).toHaveBeenCalledWith("dup-1");
    expect(invalidate.adminProfiles).toHaveBeenCalled();
    expect(invalidate.adminAccounts).toHaveBeenCalled();
    expect(invalidate.adminApplications).toHaveBeenCalled();
  });

  it("returns error when primary user not found", async () => {
    mockServiceFrom.mockReturnValue(adminProfileChain());
    mockServiceAuth.admin.getUserById
      .mockResolvedValueOnce({ data: { user: null } })
      .mockResolvedValueOnce({ data: { user: { id: "dup-1", email: "dup@test.com" } } });

    const result = await mergeAccounts("primary-1", "dup-1");

    expect(result).toEqual({ success: false, error: expect.stringContaining("not found") });
  });

  it("returns error when duplicate user not found", async () => {
    mockServiceFrom.mockReturnValue(adminProfileChain());
    mockServiceAuth.admin.getUserById
      .mockResolvedValueOnce({ data: { user: { id: "primary-1", email: "primary@test.com" } } })
      .mockResolvedValueOnce({ data: { user: null } });

    const result = await mergeAccounts("primary-1", "dup-1");

    expect(result).toEqual({ success: false, error: expect.stringContaining("not found") });
  });

  it("returns error when identity transfer fails", async () => {
    mockServiceFrom.mockReturnValue(adminProfileChain());
    mockServiceAuth.admin.getUserById
      .mockResolvedValueOnce({ data: { user: { id: "primary-1", email: "p@t.com" } } })
      .mockResolvedValueOnce({
        data: { user: { id: "dup-1", email: "d@t.com", app_metadata: { provider: "email" } } },
      });
    mockServiceRpc.mockResolvedValue({ error: { message: "transfer failed" } });

    const result = await mergeAccounts("primary-1", "dup-1");

    expect(result).toEqual({ success: false, error: "Failed to transfer identities: transfer failed" });
  });

  it("returns error when delete user fails", async () => {
    const appsDeleteChain = mockChain({ data: null, error: null });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "applications") return appsDeleteChain;
      return adminProfileChain();
    });
    mockServiceAuth.admin.getUserById
      .mockResolvedValueOnce({ data: { user: { id: "primary-1", email: "p@t.com" } } })
      .mockResolvedValueOnce({
        data: { user: { id: "dup-1", email: "d@t.com", app_metadata: { provider: "email" } } },
      });
    mockServiceRpc.mockResolvedValue({ error: null });
    mockServiceAuth.admin.deleteUser.mockResolvedValue({ error: { message: "delete failed" } });

    const result = await mergeAccounts("primary-1", "dup-1");

    expect(result).toEqual({ success: false, error: "Failed to delete duplicate user: delete failed" });
  });

  it("succeeds even when audit log insert fails (non-fatal)", async () => {
    const appsDeleteChain = mockChain({ data: null, error: null });
    const auditChain = mockChain({ data: null, error: { message: "audit insert failed" } });

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "applications") return appsDeleteChain;
      if (table === "account_merge_logs") return auditChain;
      return adminProfileChain();
    });
    mockServiceAuth.admin.getUserById
      .mockResolvedValueOnce({ data: { user: { id: "primary-1", email: "p@t.com" } } })
      .mockResolvedValueOnce({
        data: { user: { id: "dup-1", email: "d@t.com", app_metadata: { provider: "email" } } },
      });
    mockServiceRpc.mockResolvedValue({ error: null });
    mockServiceAuth.admin.deleteUser.mockResolvedValue({ error: null });

    const result = await mergeAccounts("primary-1", "dup-1");

    expect(result).toEqual({ success: true, data: undefined });
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "audit insert failed" }),
      expect.objectContaining({ action: "mergeAccounts.auditLog" }),
    );
  });
});

// ── deleteProfiles ───────────────────────────────────────

describe("deleteProfiles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deletes all profiles and invalidates cache", async () => {
    mockServiceFrom.mockReturnValue(adminProfileChain());
    mockServiceAuth.admin.deleteUser.mockResolvedValue({ error: null });

    const result = await deleteProfiles(["p1", "p2"]);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockServiceAuth.admin.deleteUser).toHaveBeenCalledTimes(2);
    expect(mockServiceAuth.admin.deleteUser).toHaveBeenCalledWith("p1");
    expect(mockServiceAuth.admin.deleteUser).toHaveBeenCalledWith("p2");
    expect(invalidate.adminProfiles).toHaveBeenCalled();
    expect(invalidate.adminAccounts).toHaveBeenCalled();
  });

  it("throws and logs when a deletion fails", async () => {
    mockServiceFrom.mockReturnValue(adminProfileChain());
    mockServiceAuth.admin.deleteUser
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ error: { message: "delete failed" } });

    const result = await deleteProfiles(["p1", "p2"]);

    expect(result).toEqual({ success: false, error: "delete failed" });
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "delete failed" }),
      expect.objectContaining({ action: "deleteProfiles" }),
    );
  });

  it("succeeds with empty array", async () => {
    mockServiceFrom.mockReturnValue(adminProfileChain());

    const result = await deleteProfiles([]);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockServiceAuth.admin.deleteUser).not.toHaveBeenCalled();
  });
});

// ── promoteToActive ──────────────────────────────────────

describe("promoteToActive", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("promotes applicant to member with active status, upserts camp year, approves draft app", async () => {
    let callCount = 0;
    const profileFetchChain = mockChain({
      data: { id: "p1", role: "applicant", status: "registered", email: "a@t.com", first_name: "A", last_name: "B" },
      error: null,
    });
    const updateChain = mockChain({ data: null, error: null });
    const upsertChain = mockChain({ data: null, error: null });
    const appUpdateChain = mockChain({ data: null, error: null });

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        callCount++;
        // First call: verifyAdmin, second call: fetch profile, third call: update
        if (callCount === 1) return adminProfileChain();
        if (callCount === 2) return profileFetchChain;
        return updateChain;
      }
      if (table === "member_camp_years") return upsertChain;
      if (table === "applications") return appUpdateChain;
      return mockChain({ data: null, error: null });
    });

    const result = await promoteToActive(["p1"]);

    expect(result).toEqual({ success: true, data: undefined });
    // Verify update was called with member role
    expect(updateChain.update).toHaveBeenCalledWith({ status: "active", role: "member" });
    expect(upsertChain.upsert).toHaveBeenCalled();
    expect(appUpdateChain.upsert).toHaveBeenCalled();
    expect(invalidate.adminProfiles).toHaveBeenCalled();
    expect(invalidate.adminAccounts).toHaveBeenCalled();
    expect(invalidate.adminApplications).toHaveBeenCalled();
  });

  it("keeps admin role, only updates status", async () => {
    let callCount = 0;
    const profileFetchChain = mockChain({
      data: { id: "p1", role: "admin", status: "registered", email: "a@t.com", first_name: "A", last_name: "B" },
      error: null,
    });
    const updateChain = mockChain({ data: null, error: null });

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        callCount++;
        if (callCount === 1) return adminProfileChain();
        if (callCount === 2) return profileFetchChain;
        return updateChain;
      }
      return mockChain({ data: null, error: null });
    });

    await promoteToActive(["p1"]);

    // For non-applicant, update is called with only status
    expect(updateChain.update).toHaveBeenCalledWith({ status: "active" });
  });

  it("skips profile not found and logs, does not block other promotions", async () => {
    let callCount = 0;
    const notFoundChain = mockChain({ data: null, error: { message: "not found" } });
    const foundChain = mockChain({
      data: { id: "p2", role: "member", status: "registered", email: "b@t.com", first_name: "B", last_name: "C" },
      error: null,
    });
    const updateChain = mockChain({ data: null, error: null });

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        callCount++;
        if (callCount === 1) return adminProfileChain(); // verifyAdmin
        if (callCount === 2) return notFoundChain; // p1 not found
        if (callCount === 3) return foundChain; // p2 found
        return updateChain; // p2 update
      }
      return mockChain({ data: null, error: null });
    });

    const result = await promoteToActive(["p1", "p2"]);

    expect(result).toEqual({ success: true, data: undefined });
    expect(logError).toHaveBeenCalled();
    expect(logInfo).toHaveBeenCalledWith(expect.stringContaining("skipped"), expect.anything());
  });

  it("invalidates cache after promotions", async () => {
    mockServiceFrom.mockReturnValue(adminProfileChain());

    await promoteToActive([]);

    expect(invalidate.adminProfiles).toHaveBeenCalled();
    expect(invalidate.adminAccounts).toHaveBeenCalled();
    expect(invalidate.adminApplications).toHaveBeenCalled();
  });
});

// ── dismissDuplicate ─────────────────────────────────────

describe("dismissDuplicate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("inserts dismissed pair and invalidates cache", async () => {
    const insertChain = mockChain({ data: null, error: null });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "dismissed_duplicates") return insertChain;
      return adminProfileChain();
    });

    const result = await dismissDuplicate("a-id", "b-id");

    expect(result).toEqual({ success: true, data: undefined });
    expect(insertChain.insert).toHaveBeenCalledWith({
      profile_id_a: "a-id",
      profile_id_b: "b-id",
      dismissed_by: "admin-user-123",
    });
    expect(invalidate.adminAccounts).toHaveBeenCalled();
  });

  it("sorts IDs alphabetically before insert", async () => {
    const insertChain = mockChain({ data: null, error: null });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "dismissed_duplicates") return insertChain;
      return adminProfileChain();
    });

    await dismissDuplicate("z-id", "a-id");

    expect(insertChain.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        profile_id_a: "a-id",
        profile_id_b: "z-id",
      }),
    );
  });
});

// ── detectDuplicates ─────────────────────────────────────

describe("detectDuplicates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function setupDetectMocks(opts: {
    profiles: Array<{
      id: string;
      first_name: string | null;
      last_name: string | null;
      email: string | null;
      role: string | null;
      status: string | null;
      created_at: string | null;
    }>;
    dismissed?: Array<{ profile_id_a: string; profile_id_b: string }>;
    authData?: Array<{ id: string; provider: string | null; last_sign_in_at: string | null }>;
  }) {
    const dismissedChain = mockChain({ data: opts.dismissed ?? [], error: null });
    const profilesChain = mockChain({ data: opts.profiles, error: null });
    const appsChain = mockChain({ data: [], error: null });
    const campYearsChain = mockChain({ data: [], error: null });

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain(); // verifyAdmin
        return profilesChain;
      }
      if (table === "dismissed_duplicates") return dismissedChain;
      if (table === "applications") return appsChain;
      if (table === "member_camp_years") return campYearsChain;
      return mockChain({ data: null, error: null });
    });

    mockServiceRpc.mockResolvedValue({ data: opts.authData ?? [], error: null });
  }

  it("groups profiles by matching first+last name", async () => {
    setupDetectMocks({
      profiles: [
        {
          id: "p1",
          first_name: "Jane",
          last_name: "Doe",
          email: "j1@t.com",
          role: "member",
          status: "active",
          created_at: "2025-01-01",
        },
        {
          id: "p2",
          first_name: "Jane",
          last_name: "Doe",
          email: "j2@t.com",
          role: "applicant",
          status: "registered",
          created_at: "2025-02-01",
        },
        {
          id: "p3",
          first_name: "Bob",
          last_name: "Smith",
          email: "b@t.com",
          role: "member",
          status: "active",
          created_at: "2025-01-01",
        },
      ],
    });

    const result = await detectDuplicates();

    expect(result).toHaveLength(1);
    expect(result[0].confidence).toBe("high");
    expect(result[0].profiles[0].id).toBe("p1");
    expect(result[0].profiles[1].id).toBe("p2");
  });

  it("emits pairwise groups for 3 profiles with same name", async () => {
    setupDetectMocks({
      profiles: [
        {
          id: "p1",
          first_name: "Jane",
          last_name: "Doe",
          email: "j1@t.com",
          role: "member",
          status: "active",
          created_at: "2025-01-01",
        },
        {
          id: "p2",
          first_name: "Jane",
          last_name: "Doe",
          email: "j2@t.com",
          role: "member",
          status: "active",
          created_at: "2025-02-01",
        },
        {
          id: "p3",
          first_name: "Jane",
          last_name: "Doe",
          email: "j3@t.com",
          role: "member",
          status: "active",
          created_at: "2025-03-01",
        },
      ],
    });

    const result = await detectDuplicates();

    // 3 choose 2 = 3 pairs
    expect(result).toHaveLength(3);
  });

  it("filters out dismissed pairs", async () => {
    setupDetectMocks({
      profiles: [
        {
          id: "p1",
          first_name: "Jane",
          last_name: "Doe",
          email: "j1@t.com",
          role: "member",
          status: "active",
          created_at: "2025-01-01",
        },
        {
          id: "p2",
          first_name: "Jane",
          last_name: "Doe",
          email: "j2@t.com",
          role: "member",
          status: "active",
          created_at: "2025-02-01",
        },
      ],
      dismissed: [{ profile_id_a: "p1", profile_id_b: "p2" }],
    });

    const result = await detectDuplicates();

    expect(result).toHaveLength(0);
  });

  it("skips profiles with name 'New User'", async () => {
    setupDetectMocks({
      profiles: [
        {
          id: "p1",
          first_name: "New",
          last_name: "User",
          email: "x@t.com",
          role: "member",
          status: "registered",
          created_at: "2025-01-01",
        },
        {
          id: "p2",
          first_name: "New",
          last_name: "User",
          email: "y@t.com",
          role: "member",
          status: "registered",
          created_at: "2025-02-01",
        },
      ],
    });

    const result = await detectDuplicates();

    expect(result).toHaveLength(0);
  });

  it("throws when profiles query fails", async () => {
    const dismissedChain = mockChain({ data: [], error: null });
    const profilesErrorChain = mockChain({ data: null, error: { message: "db error" } });

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return profilesErrorChain;
      }
      if (table === "dismissed_duplicates") return dismissedChain;
      return mockChain({ data: null, error: null });
    });

    await expect(detectDuplicates()).rejects.toThrow("Failed to load profiles");
  });

  it("returns empty array when no profiles exist", async () => {
    setupDetectMocks({ profiles: [] });

    const result = await detectDuplicates();

    expect(result).toEqual([]);
  });
});

// ── getNeedsAttention ────────────────────────────────────

describe("getNeedsAttention", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function setupAttentionMocks(opts: {
    profiles: Array<{
      id: string;
      first_name: string | null;
      last_name: string | null;
      email: string | null;
      role: string | null;
      status: string | null;
      created_at: string | null;
    }>;
    authData?: Array<{ id: string; provider: string | null; last_sign_in_at: string | null }>;
  }) {
    const profilesChain = mockChain({ data: opts.profiles, error: null });

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return profilesChain;
      }
      return mockChain({ data: null, error: null });
    });

    mockServiceRpc.mockResolvedValue({ data: opts.authData ?? [], error: null });
  }

  it("returns admin with registered status as admin_registered", async () => {
    setupAttentionMocks({
      profiles: [
        {
          id: "p1",
          first_name: "Admin",
          last_name: "User",
          email: "a@t.com",
          role: "admin",
          status: "registered",
          created_at: "2025-01-01",
        },
      ],
    });

    const result = await getNeedsAttention();

    expect(result).toHaveLength(1);
    expect(result[0].reason).toBe("admin_registered");
    expect(result[0].reasonLabel).toContain("Admin");
  });

  it("returns member with registered status as member_registered", async () => {
    setupAttentionMocks({
      profiles: [
        {
          id: "p1",
          first_name: "Member",
          last_name: "One",
          email: "m@t.com",
          role: "member",
          status: "registered",
          created_at: "2025-01-01",
        },
      ],
    });

    const result = await getNeedsAttention();

    expect(result).toHaveLength(1);
    expect(result[0].reason).toBe("member_registered");
  });

  it("returns New User who signed in as default_name_signed_in", async () => {
    setupAttentionMocks({
      profiles: [
        {
          id: "p1",
          first_name: "New",
          last_name: "User",
          email: "n@t.com",
          role: "applicant",
          status: "registered",
          created_at: "2025-01-01",
        },
      ],
      authData: [{ id: "p1", provider: "google", last_sign_in_at: "2025-01-02T00:00:00Z" }],
    });

    const result = await getNeedsAttention();

    expect(result).toHaveLength(1);
    expect(result[0].reason).toBe("default_name_signed_in");
  });

  it("filters out applicant with registered status who is not 'New User' and has not signed in", async () => {
    setupAttentionMocks({
      profiles: [
        {
          id: "p1",
          first_name: "Regular",
          last_name: "Applicant",
          email: "r@t.com",
          role: "applicant",
          status: "registered",
          created_at: "2025-01-01",
        },
      ],
    });

    const result = await getNeedsAttention();

    expect(result).toHaveLength(0);
  });

  it("returns empty array when no profiles found", async () => {
    setupAttentionMocks({ profiles: [] });

    const result = await getNeedsAttention();

    expect(result).toEqual([]);
  });
});

// ── getOrphans ───────────────────────────────────────────

describe("getOrphans", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns profiles that have never signed in", async () => {
    const profilesChain = mockChain({
      data: [
        { id: "p1", email: "a@t.com", created_at: "2025-01-01" },
        { id: "p2", email: "b@t.com", created_at: "2025-02-01" },
      ],
      error: null,
    });

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return profilesChain;
      }
      return mockChain({ data: null, error: null });
    });

    // p1 never signed in, p2 signed in
    mockServiceRpc.mockResolvedValue({
      data: [
        { id: "p1", provider: null, last_sign_in_at: null },
        { id: "p2", provider: "google", last_sign_in_at: "2025-02-02T00:00:00Z" },
      ],
      error: null,
    });

    const result = await getOrphans();

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("p1");
    expect(result[0].email).toBe("a@t.com");
  });

  it("excludes profiles that have signed in", async () => {
    const profilesChain = mockChain({
      data: [{ id: "p1", email: "a@t.com", created_at: "2025-01-01" }],
      error: null,
    });

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return profilesChain;
      }
      return mockChain({ data: null, error: null });
    });

    mockServiceRpc.mockResolvedValue({
      data: [{ id: "p1", provider: "email", last_sign_in_at: "2025-01-02T00:00:00Z" }],
      error: null,
    });

    const result = await getOrphans();

    expect(result).toHaveLength(0);
  });

  it("returns empty array when no profiles exist", async () => {
    const profilesChain = mockChain({ data: [], error: null });

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return profilesChain;
      }
      return mockChain({ data: null, error: null });
    });

    const result = await getOrphans();

    expect(result).toEqual([]);
  });

  it("throws when profiles query fails", async () => {
    const profilesErrorChain = mockChain({ data: null, error: { message: "orphans db error" } });

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return profilesErrorChain;
      }
      return mockChain({ data: null, error: null });
    });

    await expect(getOrphans()).rejects.toThrow("Failed to load profiles");
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "orphans db error" }),
      expect.objectContaining({ action: "getOrphans" }),
    );
  });
});

// ── Additional branch coverage ────────────────────────────

describe("detectDuplicates — uncovered error and data branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects when the caller is not an admin (verifyAdmin non-admin path)", async () => {
    mockServiceFrom.mockImplementation(() => mockChain({ data: { role: "member" }, error: null }));
    await expect(detectDuplicates()).rejects.toThrow();
  });

  it("throws when dismissed duplicates query fails", async () => {
    const dismissedErrorChain = mockChain({ data: null, error: { message: "dismissed error" } });

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return mockChain({ data: [], error: null });
      }
      if (table === "dismissed_duplicates") return dismissedErrorChain;
      return mockChain({ data: null, error: null });
    });

    await expect(detectDuplicates()).rejects.toThrow("Failed to load dismissed duplicates");
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "dismissed error" }),
      expect.objectContaining({ action: "detectDuplicates" }),
    );
  });

  it("throws when application counts query fails", async () => {
    const profiles = [
      {
        id: "p1",
        first_name: "Jane",
        last_name: "Doe",
        email: "j1@t.com",
        role: "member",
        status: "active",
        created_at: "2025-01-01",
      },
      {
        id: "p2",
        first_name: "Jane",
        last_name: "Doe",
        email: "j2@t.com",
        role: "member",
        status: "active",
        created_at: "2025-02-01",
      },
    ];

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return mockChain({ data: profiles, error: null });
      }
      if (table === "dismissed_duplicates") return mockChain({ data: [], error: null });
      if (table === "applications") return mockChain({ data: null, error: { message: "app counts error" } });
      if (table === "member_camp_years") return mockChain({ data: [], error: null });
      return mockChain({ data: null, error: null });
    });
    mockServiceRpc.mockResolvedValue({ data: [], error: null });

    await expect(detectDuplicates()).rejects.toThrow("Failed to load application counts");
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "app counts error" }),
      expect.objectContaining({ action: "detectDuplicates" }),
    );
  });

  it("throws when camp year counts query fails", async () => {
    const profiles = [
      {
        id: "p1",
        first_name: "Jane",
        last_name: "Doe",
        email: "j1@t.com",
        role: "member",
        status: "active",
        created_at: "2025-01-01",
      },
      {
        id: "p2",
        first_name: "Jane",
        last_name: "Doe",
        email: "j2@t.com",
        role: "member",
        status: "active",
        created_at: "2025-02-01",
      },
    ];

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return mockChain({ data: profiles, error: null });
      }
      if (table === "dismissed_duplicates") return mockChain({ data: [], error: null });
      if (table === "applications") return mockChain({ data: [], error: null });
      if (table === "member_camp_years") return mockChain({ data: null, error: { message: "camp years error" } });
      return mockChain({ data: null, error: null });
    });
    mockServiceRpc.mockResolvedValue({ data: [], error: null });

    await expect(detectDuplicates()).rejects.toThrow("Failed to load camp year counts");
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "camp years error" }),
      expect.objectContaining({ action: "detectDuplicates" }),
    );
  });

  it("throws when buildAuthMap RPC fails", async () => {
    const profiles = [
      {
        id: "p1",
        first_name: "Jane",
        last_name: "Doe",
        email: "j1@t.com",
        role: "member",
        status: "active",
        created_at: "2025-01-01",
      },
      {
        id: "p2",
        first_name: "Jane",
        last_name: "Doe",
        email: "j2@t.com",
        role: "member",
        status: "active",
        created_at: "2025-02-01",
      },
    ];

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return mockChain({ data: profiles, error: null });
      }
      if (table === "dismissed_duplicates") return mockChain({ data: [], error: null });
      if (table === "applications") return mockChain({ data: [], error: null });
      if (table === "member_camp_years") return mockChain({ data: [], error: null });
      return mockChain({ data: null, error: null });
    });
    mockServiceRpc.mockResolvedValue({ data: null, error: { message: "rpc failed" } });

    await expect(detectDuplicates()).rejects.toThrow("Failed to load auth metadata");
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "rpc failed" }),
      expect.objectContaining({ action: "buildAuthMap" }),
    );
  });

  it("populates auth info and count maps correctly for duplicate profiles", async () => {
    const profiles = [
      { id: "p1", first_name: "Jane", last_name: "Doe", email: null, role: null, status: null, created_at: null },
      { id: "p2", first_name: "Jane", last_name: "Doe", email: null, role: null, status: null, created_at: null },
    ];

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return mockChain({ data: profiles, error: null });
      }
      if (table === "dismissed_duplicates") return mockChain({ data: [], error: null });
      // p1 appears twice in apps → covers map.get() ?? 0 left side (second occurrence)
      if (table === "applications") return mockChain({ data: [{ user_id: "p1" }, { user_id: "p1" }], error: null });
      if (table === "member_camp_years") return mockChain({ data: [{ user_id: "p2" }], error: null });
      return mockChain({ data: null, error: null });
    });
    // authData with a real provider entry covers auth?.provider ?? null left side
    mockServiceRpc.mockResolvedValue({
      data: [{ id: "p1", provider: "google", last_sign_in_at: "2025-01-01T00:00:00Z" }],
      error: null,
    });

    const result = await detectDuplicates();

    expect(result).toHaveLength(1);
    const [a, b] = result[0].profiles;
    // p1 should have populated auth and 2 app count
    const p1 = [a, b].find((p) => p.id === "p1")!;
    expect(p1.provider).toBe("google");
    expect(p1.applicationCount).toBe(2);
    // null fields covered by ?? "" fallbacks
    expect(p1.email).toBe("");
    expect(p1.role).toBe("");
    expect(p1.createdAt).toBe("");
    // p2 has no auth entry (covers auth?.provider ?? null right side again from same call)
    const p2 = [a, b].find((p) => p.id === "p2")!;
    expect(p2.provider).toBeNull();
    expect(p2.campYearCount).toBe(1);
  });
});

describe("getNeedsAttention — uncovered error branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws when profiles query fails", async () => {
    const profilesErrorChain = mockChain({ data: null, error: { message: "profiles error" } });

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return profilesErrorChain;
      }
      return mockChain({ data: null, error: null });
    });

    await expect(getNeedsAttention()).rejects.toThrow("Failed to load profiles");
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "profiles error" }),
      expect.objectContaining({ action: "getNeedsAttention" }),
    );
  });
});

// ── Remaining ?? branch coverage ─────────────────────────

describe("accounts actions — remaining ?? branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // L83: authData ?? [] right side + L307/309: getOrphans null email/created_at
  it("handles null RPC auth data in getOrphans (authData ?? []) and null email/created_at fields", async () => {
    const profilesChain = mockChain({
      data: [{ id: "p1", email: null, created_at: null }],
      error: null,
    });

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return profilesChain;
      }
      return mockChain({ data: null, error: null });
    });

    // null data + no error → authData ?? [] right side (L83) → empty map
    mockServiceRpc.mockResolvedValue({ data: null, error: null });

    const result = await getOrphans();
    // empty authMap → p1 never signed in (undefined lastSignIn) → included
    expect(result).toHaveLength(1);
    expect(result[0].email).toBe(""); // null ?? "" (L307)
    expect(result[0].createdAt).toBe(""); // null ?? "" (L309)
  });

  // L142: dismissed ?? [] right side + L175: appCounts.data ?? [] + L176: campYearCounts.data ?? []
  it("handles null data (no error) for dismissed_duplicates, applications, member_camp_years", async () => {
    const profiles = [
      {
        id: "p1",
        first_name: "Jane",
        last_name: "Doe",
        email: "j1@t.com",
        role: "member",
        status: "active",
        created_at: "2025-01-01",
      },
      {
        id: "p2",
        first_name: "Jane",
        last_name: "Doe",
        email: "j2@t.com",
        role: "member",
        status: "active",
        created_at: "2025-02-01",
      },
    ];

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return mockChain({ data: profiles, error: null });
      }
      // null data + no error hits the ?? [] right side for each
      if (table === "dismissed_duplicates") return mockChain({ data: null, error: null }); // L142
      if (table === "applications") return mockChain({ data: null, error: null }); // L175
      if (table === "member_camp_years") return mockChain({ data: null, error: null }); // L176
      return mockChain({ data: null, error: null });
    });
    mockServiceRpc.mockResolvedValue({ data: [], error: null });

    const result = await detectDuplicates();
    // null dismissed → empty dismissedSet → duplicates not filtered
    expect(result).toHaveLength(1);
    // null app/campYear data → empty count maps → counts are 0
    expect(result[0].profiles[0].applicationCount).toBe(0);
    expect(result[0].profiles[0].campYearCount).toBe(0);
  });

  // L182: key === ":" continue branch (both names null → key is ":")
  it("skips profiles where both first_name and last_name are null (key === ':')", async () => {
    const profiles = [
      {
        id: "p1",
        first_name: null,
        last_name: null,
        email: "a@t.com",
        role: "member",
        status: "active",
        created_at: "2025-01-01",
      },
      {
        id: "p2",
        first_name: null,
        last_name: null,
        email: "b@t.com",
        role: "member",
        status: "active",
        created_at: "2025-02-01",
      },
    ];

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return mockChain({ data: profiles, error: null });
      }
      if (table === "dismissed_duplicates") return mockChain({ data: [], error: null });
      if (table === "applications") return mockChain({ data: [], error: null });
      if (table === "member_camp_years") return mockChain({ data: [], error: null });
      return mockChain({ data: null, error: null });
    });
    mockServiceRpc.mockResolvedValue({ data: [], error: null });

    const result = await detectDuplicates();
    // Both profiles have key ":" → skipped by the key === ":" continue branch
    expect(result).toHaveLength(0);
  });

  // L114: first_name ?? "" and L115: last_name ?? "" in toAccountProfile
  it("handles null first_name and null last_name in toAccountProfile via detectDuplicates", async () => {
    const profiles = [
      // pair 1: null first_name → key ":doe" → grouped → first_name ?? "" fires
      {
        id: "p1",
        first_name: null,
        last_name: "Doe",
        email: "j1@t.com",
        role: "member",
        status: "active",
        created_at: "2025-01-01",
      },
      {
        id: "p2",
        first_name: null,
        last_name: "Doe",
        email: "j2@t.com",
        role: "member",
        status: "active",
        created_at: "2025-02-01",
      },
      // pair 2: null last_name → key "jane:" → grouped → last_name ?? "" fires
      {
        id: "p3",
        first_name: "Jane",
        last_name: null,
        email: "j3@t.com",
        role: "member",
        status: "active",
        created_at: "2025-01-01",
      },
      {
        id: "p4",
        first_name: "Jane",
        last_name: null,
        email: "j4@t.com",
        role: "member",
        status: "active",
        created_at: "2025-02-01",
      },
    ];

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return mockChain({ data: profiles, error: null });
      }
      if (table === "dismissed_duplicates") return mockChain({ data: [], error: null });
      if (table === "applications") return mockChain({ data: [], error: null });
      if (table === "member_camp_years") return mockChain({ data: [], error: null });
      return mockChain({ data: null, error: null });
    });
    mockServiceRpc.mockResolvedValue({ data: [], error: null });

    const result = await detectDuplicates();
    expect(result).toHaveLength(2);

    const allProfiles = result.flatMap((g) => g.profiles);
    const p1 = allProfiles.find((p) => p.id === "p1")!;
    expect(p1.firstName).toBe(""); // null ?? "" (L114)

    const p3 = allProfiles.find((p) => p.id === "p3")!;
    expect(p3.lastName).toBe(""); // null ?? "" (L115)
  });

  // L262-264, L269: null fields in getNeedsAttention results
  it("handles null first_name/last_name/email/created_at in getNeedsAttention output", async () => {
    const profilesChain = mockChain({
      data: [
        {
          id: "p1",
          first_name: null,
          last_name: null,
          email: null,
          role: "admin",
          status: "registered",
          created_at: null,
        },
      ],
      error: null,
    });

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return profilesChain;
      }
      return mockChain({ data: null, error: null });
    });
    mockServiceRpc.mockResolvedValue({ data: [], error: null });

    const result = await getNeedsAttention();
    expect(result).toHaveLength(1);
    expect(result[0].reason).toBe("admin_registered");
    expect(result[0].firstName).toBe(""); // null ?? "" (L262)
    expect(result[0].lastName).toBe(""); // null ?? "" (L263)
    expect(result[0].email).toBe(""); // null ?? "" (L264)
    expect(result[0].createdAt).toBe(""); // null ?? "" (L269)
  });

  // L332: profileError ?? new Error("Profile not found") right side
  it("uses 'Profile not found' error when profile fetch returns null data with no error in promoteToActive", async () => {
    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        // null data + null error → profileError is null, !p is true → hits ?? right side
        return mockChain({ data: null, error: null });
      }
      return mockChain({ data: null, error: null });
    });

    const result = await promoteToActive(["p1"]);
    // p1 is skipped (null profile with no error), overall still succeeds
    expect(result).toEqual({ success: true, data: undefined });
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Profile not found" }),
      expect.objectContaining({ action: "promoteToActive" }),
    );
  });

  // L462: duplicateEmail ?? "" and L463: duplicateProvider ?? "email"
  it("uses '' for null email and 'email' for missing provider in mergeAccounts audit log", async () => {
    const appsDeleteChain = mockChain({ data: null, error: null });
    const auditChain = mockChain({ data: null, error: null });

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "applications") return appsDeleteChain;
      if (table === "account_merge_logs") return auditChain;
      return adminProfileChain();
    });

    mockServiceAuth.admin.getUserById
      .mockResolvedValueOnce({ data: { user: { id: "primary-1", email: "primary@test.com" } } })
      // null email + no app_metadata → exercises L462 and L463
      .mockResolvedValueOnce({ data: { user: { id: "dup-1", email: null, app_metadata: null } } });

    mockServiceRpc.mockResolvedValue({ error: null });
    mockServiceAuth.admin.deleteUser.mockResolvedValue({ error: null });

    const result = await mergeAccounts("primary-1", "dup-1");
    expect(result).toEqual({ success: true, data: undefined });

    const auditArg = auditChain.insert.mock.calls[0][0];
    expect(auditArg.merged_profile_email).toBe(""); // null ?? "" (L462)
    expect(auditArg.merged_auth_provider).toBe("email"); // null?.provider ?? "email" (L463)
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: getNeedsAttention — null role/status (B44/B45 arm1)
// ---------------------------------------------------------------------------

describe("getNeedsAttention — null role and status (B44/B45)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maps null role and status to empty strings for default_name_signed_in profile", async () => {
    const profilesChain = mockChain({
      data: [
        {
          id: "p1",
          first_name: "New",
          last_name: "User",
          email: "new@test.com",
          role: null, // B44 arm1: p.role ?? "" uses right side
          status: null, // B45 arm1: p.status ?? "" uses right side
          created_at: "2025-01-01",
        },
      ],
      error: null,
    });

    let profilesCallCount = 0;
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        profilesCallCount++;
        if (profilesCallCount === 1) return adminProfileChain();
        return profilesChain;
      }
      return mockChain({ data: null, error: null });
    });
    mockServiceRpc.mockResolvedValue({
      data: [{ id: "p1", provider: "google", last_sign_in_at: "2025-01-02T00:00:00Z" }],
      error: null,
    });

    const result = await getNeedsAttention();
    expect(result).toHaveLength(1);
    expect(result[0].reason).toBe("default_name_signed_in");
    expect(result[0].role).toBe(""); // null ?? ""
    expect(result[0].status).toBe(""); // null ?? ""
  });
});
