import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock Clerk auth
vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

// Mock Clerk client — vi.hoisted() ensures these are initialized before vi.mock hoisting
const mockCreateUser = vi.hoisted(() => vi.fn().mockResolvedValue({ id: "clerk-new-user" }));
const mockGetUserList = vi.hoisted(() => vi.fn().mockResolvedValue({ data: [] }));

vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: vi.fn().mockResolvedValue({
    users: {
      createUser: mockCreateUser,
      getUserList: mockGetUserList,
    },
  }),
}));

// Mock cache invalidation
vi.mock("@/lib/cache", () => ({
  invalidate: { adminProfiles: vi.fn() },
}));

// Drizzle mock helpers
const mockFindMany = vi.fn();
const mockFindFirst = vi.fn();
const mockInsertValues = vi.fn();
const mockUpdateSet = vi.fn();
const mockUpdateWhere = vi.fn();

vi.mock("@/lib/drizzle", () => ({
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
        return { onConflictDoNothing: vi.fn() };
      },
    }),
    update: () => ({
      set: (...args: unknown[]) => {
        mockUpdateSet(...args);
        return { where: mockUpdateWhere };
      },
    }),
  },
}));

import { invalidate } from "@/lib/cache";
import type { ImportRow } from "@/lib/csv/parse";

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
    mockCreateUser.mockResolvedValue({ id: "clerk-new-user" });
    mockInsertValues.mockResolvedValue(undefined);
  });

  it("creates Clerk users and inserts profiles", async () => {
    const rows: ImportRow[] = [{ name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" }];

    const result = await bulkCreateUsers(rows);

    expect(result).toEqual({ created: 1, failed: 0, errors: [] });
    expect(mockCreateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        emailAddress: ["alice@example.com"],
        firstName: "Alice",
        lastName: "Smith",
        skipPasswordRequirement: true,
      }),
    );
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("handles form_identifier_exists by looking up existing Clerk user", async () => {
    mockCreateUser.mockRejectedValueOnce({
      errors: [{ code: "form_identifier_exists", message: "already exists" }],
    });
    mockGetUserList.mockResolvedValueOnce({ data: [{ id: "existing-clerk-user" }] });

    const rows: ImportRow[] = [{ name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" }];

    const result = await bulkCreateUsers(rows);

    expect(result).toEqual({ created: 1, failed: 0, errors: [] });
    expect(mockGetUserList).toHaveBeenCalledWith({ emailAddress: ["alice@example.com"] });
  });

  it("tracks failures and continues when Clerk user creation fails with non-exists error", async () => {
    mockCreateUser
      .mockRejectedValueOnce({
        errors: [{ code: "some_other_error", message: "Service unavailable" }],
      })
      .mockResolvedValueOnce({ id: "clerk-user-2" });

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

  it("tracks failure when form_identifier_exists but no user found in Clerk", async () => {
    mockCreateUser.mockRejectedValueOnce({
      errors: [{ code: "form_identifier_exists", message: "already exists" }],
    });
    mockGetUserList.mockResolvedValueOnce({ data: [] }); // no user found

    const rows: ImportRow[] = [{ name: "Alice", email: "alice@example.com", role: "member", status: "active" }];

    const result = await bulkCreateUsers(rows);

    if (!("error" in result)) {
      expect(result.failed).toBe(1);
      expect(result.errors[0]).toContain("alice@example.com");
    }
  });
});

describe("sendWelcomeBroadcast", () => {
  it("returns error that broadcasts are handled by third party", async () => {
    const rows: ImportRow[] = [{ name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" }];
    const result = await sendWelcomeBroadcast(rows);
    expect(result).toEqual({ error: "Broadcasts and bulk email are handled by a third-party service." });
  });
});
