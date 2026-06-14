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
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    role: "admin",
    email: "admin@test.com",
  }),
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    role: "admin",
    email: "admin@test.com",
  }),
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
  db: {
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

import {
  bulkCreateUsers,
  getUninvitedCount,
  getUninvitedMembers,
  sendInviteBroadcast,
  sendInviteToMember,
  sendWelcomeBroadcast,
  validateImportEmails,
} from "./import-actions";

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
    mockListUsers.mockResolvedValueOnce({
      data: { users: [{ id: "existing-supabase-user", email: "alice@example.com" }] },
      error: null,
    });

    const rows: ImportRow[] = [{ name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" }];

    const result = await bulkCreateUsers(rows);

    expect(result).toEqual({ created: 1, failed: 0, errors: [] });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ supabaseUserId: "existing-supabase-user" }),
    );
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("reuses fetched Supabase users for duplicate rows in the same import", async () => {
    mockCreateUser
      .mockResolvedValueOnce(supabaseError("User already registered"))
      .mockResolvedValueOnce(supabaseError("User already registered"));
    mockListUsers.mockResolvedValueOnce({
      data: {
        users: [
          { id: "existing-supabase-user-1", email: "alice@example.com" },
          { id: "existing-supabase-user-2", email: "bob@example.com" },
        ],
      },
      error: null,
    });

    const rows: ImportRow[] = [
      { name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" },
      { name: "Bob Jones", email: "bob@example.com", role: "member", status: "active" },
    ];

    const result = await bulkCreateUsers(rows);

    expect(result).toEqual({ created: 2, failed: 0, errors: [] });
    expect(mockListUsers).toHaveBeenCalledTimes(1);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ supabaseUserId: "existing-supabase-user-1" }),
    );
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ supabaseUserId: "existing-supabase-user-2" }),
    );
  });
});

describe("sendWelcomeBroadcast", () => {
  it("returns error that broadcasts are handled by third party", async () => {
    const rows: ImportRow[] = [{ name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" }];
    const result = await sendWelcomeBroadcast(rows);
    expect(result).toEqual({ error: "Broadcasts and bulk email are handled by a third-party service." });
  });
});

describe("bulkCreateUsers — edge cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateUser.mockResolvedValue(supabaseUser("supabase-new-user"));
    mockDeleteUser.mockResolvedValue({ data: {}, error: null });
    mockListUsers.mockResolvedValue({ data: { users: [] }, error: null });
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

describe("getUninvitedCount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns the count of uninvited members", async () => {
    mockFindMany.mockResolvedValue([
      { id: "1", email: "one@example.com" },
      { id: "2", email: "two@example.com" },
      { id: "3", email: "three@example.com" },
    ]);

    const count = await getUninvitedCount();

    expect(count).toBe(3);
    expect(mockFindMany).toHaveBeenCalled();
  });

  it("does not count malformed invite emails", async () => {
    mockFindMany.mockResolvedValue([
      { id: "1", email: "one@example.com" },
      { id: "2", email: "bad@@example.com" },
      { id: "3", email: "" },
    ]);

    const count = await getUninvitedCount();

    expect(count).toBe(1);
  });

  it("returns 0 when no uninvited members exist", async () => {
    mockFindMany.mockResolvedValue([]);

    const count = await getUninvitedCount();

    expect(count).toBe(0);
  });

  it("returns 0 and logs error when database query fails", async () => {
    mockFindMany.mockRejectedValue(new Error("DB connection lost"));

    const count = await getUninvitedCount();

    expect(count).toBe(0);
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "countUninvitedMembers" });
  });
});

describe("getUninvitedMembers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns list of uninvited members with mapped fields", async () => {
    mockFindMany.mockResolvedValue([
      { id: "u1", name: "Alice Smith", email: "alice@example.com" },
      { id: "u2", name: "Bob Jones", email: "bob@example.com" },
    ]);

    const members = await getUninvitedMembers();

    expect(members).toEqual([
      { id: "u1", name: "Alice Smith", email: "alice@example.com" },
      { id: "u2", name: "Bob Jones", email: "bob@example.com" },
    ]);
  });

  it("returns 'Unknown' for members with null name", async () => {
    mockFindMany.mockResolvedValue([{ id: "u1", name: null, email: "noname@example.com" }]);

    const members = await getUninvitedMembers();

    expect(members).toEqual([{ id: "u1", name: "Unknown", email: "noname@example.com" }]);
  });

  it("prefers firstName and lastName when building invite preview names", async () => {
    mockFindMany.mockResolvedValue([
      { id: "u1", name: "Ignored Name", firstName: "Alice", lastName: "Smith", email: "alice@example.com" },
    ]);

    const members = await getUninvitedMembers();

    expect(members).toEqual([{ id: "u1", name: "Alice Smith", email: "alice@example.com" }]);
  });

  it("normalizes and strips unsafe characters from invite preview names", async () => {
    mockFindMany.mockResolvedValue([
      { id: "u1", name: "\uFF21li\x01\uFFFd<script>ce</script>", email: "alice@example.com" },
    ]);

    const members = await getUninvitedMembers();

    expect(members).toEqual([{ id: "u1", name: "Aliscriptce/script", email: "alice@example.com" }]);
  });

  it("preserves valid surrogate pairs and removes unpaired surrogates from invite preview names", async () => {
    mockFindMany.mockResolvedValue([{ id: "u1", name: "Alice 😀\uD800 Smith", email: "alice@example.com" }]);

    const members = await getUninvitedMembers();

    expect(members).toEqual([{ id: "u1", name: "Alice 😀 Smith", email: "alice@example.com" }]);
  });

  it("collapses whitespace and truncates very long invite preview names", async () => {
    mockFindMany.mockResolvedValue([{ id: "u1", name: `Alice   ${"A".repeat(210)}`, email: "alice@example.com" }]);

    const members = await getUninvitedMembers();

    expect(members[0].name).toHaveLength(200);
    expect(members[0].name).toMatch(/^Alice A+/);
    expect(members[0].name.endsWith("...")).toBe(true);
  });

  it("excludes invalid invite emails from the returned preview list", async () => {
    mockFindMany.mockResolvedValue([
      { id: "u1", name: "Alice", email: "alice@example.com" },
      { id: "u2", name: "Bad", email: "bad@@example.com" },
      { id: "u3", name: "Blank", email: "" },
    ]);

    const members = await getUninvitedMembers();

    expect(members).toEqual([{ id: "u1", name: "Alice", email: "alice@example.com" }]);
  });

  it("returns empty array when no uninvited members exist", async () => {
    mockFindMany.mockResolvedValue([]);

    const members = await getUninvitedMembers();

    expect(members).toEqual([]);
  });

  it("returns empty array and logs error when database query fails", async () => {
    mockFindMany.mockRejectedValue(new Error("Query timeout"));

    const members = await getUninvitedMembers();

    expect(members).toEqual([]);
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "getUninvitedMembers" });
  });
});

describe("sendInviteBroadcast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("marks all uninvited members as invited and returns sent count", async () => {
    mockFindMany.mockResolvedValue([
      { id: "u1", name: "Alice", email: "alice@example.com" },
      { id: "u2", name: "Bob", email: "bob@example.com" },
    ]);
    mockUpdateWhere.mockResolvedValue(undefined);

    const result = await sendInviteBroadcast();

    expect(result).toEqual({ sent: 2, failed: 0 });
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ invitedAt: expect.any(String) }));
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("does not mark malformed invite emails as sent", async () => {
    mockFindMany.mockResolvedValue([
      { id: "u1", name: "Alice", email: "alice@example.com" },
      { id: "u2", name: "Bad", email: "bad@@example.com" },
    ]);
    mockUpdateWhere.mockResolvedValue(undefined);

    const result = await sendInviteBroadcast();

    expect(result).toEqual({ sent: 1, failed: 0 });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("returns error when no uninvited members found", async () => {
    mockFindMany.mockResolvedValue([]);

    const result = await sendInviteBroadcast();

    expect(result).toEqual({ sent: 0, failed: 0, error: "No uninvited members found" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("returns specific error when uninvited members have no valid email addresses", async () => {
    mockFindMany.mockResolvedValue([{ id: "u1", name: "Bad", email: "bad@@example.com" }]);

    const result = await sendInviteBroadcast();

    expect(result).toEqual({ sent: 0, failed: 0, error: "No uninvited members with valid email addresses found" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("still returns sent count even when update fails (logs error)", async () => {
    mockFindMany.mockResolvedValue([{ id: "u1", name: "Alice", email: "alice@example.com" }]);
    mockUpdateWhere.mockRejectedValue(new Error("Update failed"));

    const result = await sendInviteBroadcast();

    // The function catches the update error and continues
    expect(result).toEqual({ sent: 1, failed: 0 });
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "sendInviteBroadcast.updateInvitedAt" });
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns error when the initial query fails", async () => {
    mockFindMany.mockRejectedValue(new Error("DB unavailable"));

    const result = await sendInviteBroadcast();

    expect(result).toEqual({ sent: 0, failed: 0, error: "DB unavailable" });
  });
});

describe("sendInviteToMember", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("marks a member as invited and returns success", async () => {
    mockFindFirst.mockResolvedValue({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
      invitedAt: null,
    });
    mockUpdateWhere.mockResolvedValue(undefined);

    const result = await sendInviteToMember("u1");

    expect(result).toEqual({ success: true });
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ invitedAt: expect.any(String) }));
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns error when profile is not found", async () => {
    mockFindFirst.mockResolvedValue(undefined);

    const result = await sendInviteToMember("nonexistent");

    expect(result).toEqual({ success: false, error: "Profile not found" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("returns error when member has already been invited", async () => {
    mockFindFirst.mockResolvedValue({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
      invitedAt: "2026-01-15T00:00:00.000Z",
    });

    const result = await sendInviteToMember("u1");

    expect(result).toEqual({ success: false, error: "Member has already been invited" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("returns error when member email is malformed", async () => {
    mockFindFirst.mockResolvedValue({
      id: "u1",
      name: "Alice",
      email: "bad@@example.com",
      invitedAt: null,
    });

    const result = await sendInviteToMember("u1");

    expect(result).toEqual({ success: false, error: "Member does not have a valid email address" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(invalidate.adminProfiles).not.toHaveBeenCalled();
  });

  it("returns failure when DB update fails", async () => {
    mockFindFirst.mockResolvedValue({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
      invitedAt: null,
    });
    mockUpdateWhere.mockRejectedValue(new Error("Update failed"));

    const result = await sendInviteToMember("u1");

    expect(result).toEqual({ success: false, error: "Failed to send invite email. Please try again." });
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "markInvited.enqueueEmail" });
  });
});
