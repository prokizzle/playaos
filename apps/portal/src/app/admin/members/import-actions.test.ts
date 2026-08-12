import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// PLA-390: gate added to bulkCreateUsers per row. Default to no-op so existing
// tests pass; per-test overrides simulate the at-cap rejection on specific rows.
vi.mock("@playa-os/portal-data/gates/plan-limits", () => ({
  checkPlanLimit: vi.fn().mockResolvedValue(undefined),
  // Pure predicates — preserve real behavior so callers' branch logic is testable.
  statusCountsAgainstMemberCap: (s: string) => s === "approved" || s === "active",
  statusCountsAgainstAdminCap: (s: string) => s === "approved" || s === "active",
}));

// Mock portal auth
const { mockRequireAdminContext } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    role: "admin",
    email: "admin@test.com",
  }),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    role: "admin",
    email: "admin@test.com",
  }),
  requireAdminContext: (...args: unknown[]) => mockRequireAdminContext(...args),
}));

function supabaseUser(id: string) {
  return { data: { user: { id } }, error: null };
}

function supabaseError(message: string) {
  return { data: { user: null }, error: { message } };
}

// Mock Supabase Admin client — vi.hoisted() ensures these are initialized before vi.mock hoisting
const mockGenerateLink = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    data: { properties: { action_link: "https://app.playaos.app/auth/confirm?token=test" } },
    error: null,
  }),
);
const mockCreateUser = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ data: { user: { id: "supabase-new-user" } }, error: null }),
);
const mockDeleteUser = vi.hoisted(() => vi.fn().mockResolvedValue({ data: {}, error: null }));
const mockListUsers = vi.hoisted(() => vi.fn().mockResolvedValue({ data: { users: [] }, error: null }));
const mockGetSupabaseUserIdByEmail = vi.hoisted(() => vi.fn().mockResolvedValue(null));

vi.mock("@playa-os/db/queries", () => ({
  getSupabaseUserIdByEmail: (...args: unknown[]) => mockGetSupabaseUserIdByEmail(...args),
}));

vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    auth: {
      admin: {
        createUser: mockCreateUser,
        deleteUser: mockDeleteUser,
        listUsers: mockListUsers,
        generateLink: mockGenerateLink,
      },
    },
  })),
}));

// Mock cache invalidation
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminProfiles: vi.fn() },
}));

// Drizzle mock helpers
const mockFindMany = vi.fn();
const mockFindFirst = vi.fn();
const mockInsertValues = vi.fn();
const mockReturning = vi.hoisted(() => vi.fn());
const mockUpdateSet = vi.fn();
const mockUpdateWhere = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: {
        findMany: (...args: unknown[]) => mockFindMany(...args),
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
    insert: () => ({
      values: (...args: unknown[]) => {
        mockInsertValues(...args);
        return { onConflictDoNothing: () => ({ returning: mockReturning }) };
      },
    }),
    update: () => ({
      set: (...args: unknown[]) => {
        mockUpdateSet(...args);
        return { where: mockUpdateWhere };
      },
    }),
    execute: vi.fn().mockResolvedValue(undefined),
  },
}));

import { invalidate } from "@playa-os/portal-infra/cache";
import type { ImportRow } from "@playa-os/portal-infra/csv/parse";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { bulkCreateUsers, sendWelcomeBroadcast, validateImportEmails } from "./import-actions";

describe("validateImportEmails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty duplicates when no emails exist in DB", async () => {
    mockFindMany.mockResolvedValue([]);

    const result = await validateImportEmails(["alice@example.com", "bob@example.com"]);

    expect(result).toHaveProperty("duplicates");
    if ("duplicates" in result) {
      expect(result.duplicates).toEqual([]);
    }
  });

  it("returns duplicates when emails already exist", async () => {
    mockFindMany.mockResolvedValue([{ email: "alice@example.com" }]);

    const result = await validateImportEmails(["alice@example.com", "bob@example.com"]);

    expect(result).toHaveProperty("duplicates");
    if ("duplicates" in result) {
      expect(result.duplicates).toEqual(["alice@example.com"]);
    }
  });

  it("returns error when database query fails", async () => {
    mockFindMany.mockRejectedValue(new Error("DB error"));

    const result = await validateImportEmails(["alice@example.com"]);

    expect(result).toHaveProperty("error");
  });
});

describe("bulkCreateUsers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateUser.mockResolvedValue(supabaseUser("supabase-new-user"));
    mockDeleteUser.mockResolvedValue({ data: {}, error: null });
    mockListUsers.mockResolvedValue({ data: { users: [] }, error: null });
    mockGetSupabaseUserIdByEmail.mockResolvedValue(null);
    mockInsertValues.mockResolvedValue(undefined);
    // Default: insert succeeds and returns the new row
    mockReturning.mockResolvedValue([{ id: "profile-id" }]);
  });

  it("calls checkPlanLimit per active/approved row but not per applicant row (PLA-390 gate)", async () => {
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(checkPlanLimit).mockClear();

    const rows: ImportRow[] = [
      { name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" },
      { name: "Bob Jones", email: "bob@example.com", role: "applicant", status: "applicant" },
      { name: "Carol Doe", email: "carol@example.com", role: "member", status: "approved" },
    ];

    await bulkCreateUsers(rows);

    expect(checkPlanLimit).toHaveBeenCalledTimes(2);
    expect(checkPlanLimit).toHaveBeenCalledWith(expect.any(String), "members");
  });

  it("skips a row and continues batch when checkPlanLimit throws PlanLimitError (PLA-390 gate)", async () => {
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    const { PlanLimitError } = await import("@playa-os/portal-infra/errors");
    vi.mocked(checkPlanLimit)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(
        new PlanLimitError({ limitName: "members", currentCount: 10, maxAllowed: 10, planName: "Free" }),
      )
      .mockResolvedValueOnce(undefined);

    const rows: ImportRow[] = [
      { name: "Alice", email: "alice@example.com", role: "member", status: "active" },
      { name: "Bob", email: "bob@example.com", role: "member", status: "active" },
      { name: "Carol", email: "carol@example.com", role: "member", status: "active" },
    ];

    const result = await bulkCreateUsers(rows);

    if ("error" in result) throw new Error(`unexpected batch error: ${result.error}`);
    expect(result.created).toBe(2);
    expect(result.failed).toBe(1);
    expect(result.errors[0]).toContain("bob@example.com");
    expect(result.errors[0]).toContain("plan member cap reached");
    // The cap-rejected row must NOT have created a Supabase user — gate runs
    // before Supabase write so a 50-row over-cap import doesn't leave 40 orphan
    // identities behind.
    expect(mockCreateUser).toHaveBeenCalledTimes(2);
    expect(mockCreateUser).not.toHaveBeenCalledWith(expect.objectContaining({ email: "bob@example.com" }));
  });

  it("gates the admin plan cap for admin-role rows", async () => {
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    vi.mocked(checkPlanLimit).mockClear();

    const rows: ImportRow[] = [
      { name: "Alice Admin", email: "alice@example.com", role: "admin", status: "active" },
      { name: "Bob Member", email: "bob@example.com", role: "member", status: "active" },
    ];

    await bulkCreateUsers(rows);

    // Admin row consumes BOTH the member and admin cap; member row only the member cap.
    expect(checkPlanLimit).toHaveBeenCalledWith(expect.any(String), "admins");
    expect(checkPlanLimit).toHaveBeenCalledWith(expect.any(String), "members");
  });

  it("skips an admin row and continues batch when the admin cap is reached", async () => {
    const { checkPlanLimit } = await import("@playa-os/portal-data/gates/plan-limits");
    const { PlanLimitError } = await import("@playa-os/portal-infra/errors");
    // First row (admin): member cap ok, admin cap rejected.
    vi.mocked(checkPlanLimit)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(
        new PlanLimitError({ limitName: "admins", currentCount: 2, maxAllowed: 2, planName: "Free" }),
      )
      .mockResolvedValue(undefined);

    const rows: ImportRow[] = [
      { name: "Alice Admin", email: "alice@example.com", role: "admin", status: "active" },
      { name: "Bob Member", email: "bob@example.com", role: "member", status: "active" },
    ];

    const result = await bulkCreateUsers(rows);

    if ("error" in result) throw new Error(`unexpected batch error: ${result.error}`);
    expect(result.created).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.errors[0]).toContain("alice@example.com");
    expect(result.errors[0]).toContain("plan admin cap reached");
    // Cap rejected before any Supabase write — no orphan identity for the admin row.
    expect(mockCreateUser).not.toHaveBeenCalledWith(expect.objectContaining({ email: "alice@example.com" }));
  });

  it("creates Supabase users and inserts profiles", async () => {
    const rows: ImportRow[] = [{ name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" }];

    const result = await bulkCreateUsers(rows);

    expect(result).toEqual({ created: 1, failed: 0, errors: [] });
    expect(mockCreateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "alice@example.com",
        email_confirm: true,
        user_metadata: expect.objectContaining({
          first_name: "Alice",
          last_name: "Smith",
        }),
      }),
    );
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("tracks failures and continues when Supabase user creation fails", async () => {
    mockCreateUser
      .mockResolvedValueOnce(supabaseError("Service unavailable"))
      .mockResolvedValueOnce(supabaseUser("supabase-user-2"));

    const rows: ImportRow[] = [
      { name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" },
      { name: "Bob Jones", email: "bob@example.com", role: "member", status: "active" },
    ];

    const result = await bulkCreateUsers(rows);

    if (!("error" in result)) {
      expect(result.created).toBe(1);
      expect(result.failed).toBe(1);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain("alice@example.com");
    }
  });

  it("links an existing Supabase user when createUser reports a duplicate", async () => {
    mockCreateUser.mockResolvedValueOnce(supabaseError("User already registered"));
    mockGetSupabaseUserIdByEmail.mockResolvedValueOnce("existing-supabase-user");

    const rows: ImportRow[] = [{ name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" }];

    const result = await bulkCreateUsers(rows);

    expect(result).toEqual({ created: 1, failed: 0, errors: [] });
    expect(mockGetSupabaseUserIdByEmail).toHaveBeenCalledWith(expect.anything(), "alice@example.com");
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ supabaseUserId: "existing-supabase-user" }),
    );
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("resolves each duplicate row via indexed email lookup", async () => {
    mockCreateUser
      .mockResolvedValueOnce(supabaseError("User already registered"))
      .mockResolvedValueOnce(supabaseError("User already registered"));
    mockGetSupabaseUserIdByEmail
      .mockResolvedValueOnce("existing-supabase-user-1")
      .mockResolvedValueOnce("existing-supabase-user-2");

    const rows: ImportRow[] = [
      { name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" },
      { name: "Bob Jones", email: "bob@example.com", role: "member", status: "active" },
    ];

    const result = await bulkCreateUsers(rows);

    expect(result).toEqual({ created: 2, failed: 0, errors: [] });
    expect(mockGetSupabaseUserIdByEmail).toHaveBeenCalledTimes(2);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ supabaseUserId: "existing-supabase-user-1" }),
    );
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ supabaseUserId: "existing-supabase-user-2" }),
    );
  });
});

describe("sendWelcomeBroadcast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("requires admin context before returning the stub error", async () => {
    const rows: ImportRow[] = [{ name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" }];
    const result = await sendWelcomeBroadcast(rows);
    expect(mockRequireAdminContext).toHaveBeenCalled();
    expect(result).toEqual({ error: "Broadcasts and bulk email are handled by a third-party service." });
  });

  it("rejects when requireAdminContext throws", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(sendWelcomeBroadcast([])).rejects.toThrow("Forbidden");
  });
});

describe("bulkCreateUsers — edge cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateUser.mockResolvedValue(supabaseUser("supabase-new-user"));
    mockDeleteUser.mockResolvedValue({ data: {}, error: null });
    mockListUsers.mockResolvedValue({ data: { users: [] }, error: null });
    mockGetSupabaseUserIdByEmail.mockResolvedValue(null);
    mockInsertValues.mockResolvedValue(undefined);
    mockReturning.mockResolvedValue([{ id: "profile-id" }]);
  });

  it("handles row with empty name gracefully", async () => {
    const rows: ImportRow[] = [{ name: "", email: "noname@example.com", role: "member", status: "active" }];

    const result = await bulkCreateUsers(rows);

    expect(result).toEqual({ created: 1, failed: 0, errors: [] });
    expect(mockCreateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "noname@example.com",
        user_metadata: expect.objectContaining({
          first_name: undefined,
          last_name: undefined,
        }),
      }),
    );
  });

  it("handles row with single-word name (no last name)", async () => {
    const rows: ImportRow[] = [{ name: "Madonna", email: "madonna@example.com", role: "member", status: "active" }];

    const result = await bulkCreateUsers(rows);

    expect(result).toEqual({ created: 1, failed: 0, errors: [] });
    expect(mockCreateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        user_metadata: expect.objectContaining({
          first_name: "Madonna",
          last_name: undefined,
        }),
      }),
    );
  });

  it("handles row with multi-part last name", async () => {
    const rows: ImportRow[] = [
      { name: "Jean Claude Van Damme", email: "jcvd@example.com", role: "member", status: "active" },
    ];

    await bulkCreateUsers(rows);

    expect(mockCreateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        user_metadata: expect.objectContaining({
          first_name: "Jean",
          last_name: "Claude Van Damme",
        }),
      }),
    );
  });

  it("passes optional fields (phone, playa_name) to profile insert", async () => {
    const rows: ImportRow[] = [
      {
        name: "Alice Smith",
        email: "alice@example.com",
        phone: "555-1234",
        playa_name: "Sparkle",
        role: "member",
        status: "active",
      },
    ];

    await bulkCreateUsers(rows);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        phone: "555-1234",
        playaName: "Sparkle",
      }),
    );
  });

  it("handles Supabase thrown error", async () => {
    mockCreateUser.mockRejectedValueOnce(new Error("Network timeout"));

    const rows: ImportRow[] = [{ name: "Alice", email: "alice@example.com", role: "member", status: "active" }];

    const result = await bulkCreateUsers(rows);

    if (!("error" in result)) {
      expect(result.failed).toBe(1);
      expect(result.errors[0]).toContain("alice@example.com");
    }
  });

  it("rolls back Supabase user and counts as failed when DB insert fails", async () => {
    mockReturning.mockRejectedValueOnce(new Error("DB insert failed"));

    const rows: ImportRow[] = [{ name: "Alice", email: "alice@example.com", role: "member", status: "active" }];

    const result = await bulkCreateUsers(rows);

    // DB insert failure should count as failed, not created
    if (!("error" in result)) {
      expect(result.created).toBe(0);
      expect(result.failed).toBe(1);
      expect(result.errors[0]).toContain("alice@example.com");
    }
    expect(logError).toHaveBeenCalled();
    // Newly-created Supabase user should be rolled back
    expect(mockDeleteUser).toHaveBeenCalledWith("supabase-new-user");
  });

  it("processes multiple rows and tracks mixed success/failure", async () => {
    mockCreateUser
      .mockResolvedValueOnce(supabaseUser("supabase-1"))
      .mockResolvedValueOnce(supabaseError("Too many requests"))
      .mockResolvedValueOnce(supabaseUser("supabase-3"));

    const rows: ImportRow[] = [
      { name: "Alice", email: "alice@example.com", role: "member", status: "active" },
      { name: "Bob", email: "bob@example.com", role: "member", status: "active" },
      { name: "Carol", email: "carol@example.com", role: "member", status: "active" },
    ];

    const result = await bulkCreateUsers(rows);

    if (!("error" in result)) {
      expect(result.created).toBe(2);
      expect(result.failed).toBe(1);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain("bob@example.com");
    }
  });
});
