import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock factories are hoisted — any variables they reference must be hoisted too.
const { mockDeleteUser, mockUpdate, mockDelete, mockInsert, drizzleFindFirstQueue } = vi.hoisted(() => {
  const mockDeleteUser = vi.fn().mockResolvedValue(undefined);
  const mockUpdate = vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) })) }));
  const mockDelete = vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) }));
  const mockInsert = vi.fn(() => ({ values: vi.fn().mockResolvedValue([]) }));
  const drizzleFindFirstQueue: unknown[] = [];
  return { mockDeleteUser, mockUpdate, mockDelete, mockInsert, drizzleFindFirstQueue };
});

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

// Mock logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock cache invalidation
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    adminProfiles: vi.fn(),
    adminAccounts: vi.fn(),
  },
}));

// Mock Clerk auth
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-1",
    userId: "admin-1",
    clerkUserId: "clerk-admin-1",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

// Mock clerkClient
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: vi.fn().mockResolvedValue({
    users: { deleteUser: mockDeleteUser },
  }),
}));

// Mock Drizzle
vi.mock("@playa-os/db/client", () => {
  interface MockDb {
    transaction: (fn: (tx: MockDb) => Promise<unknown>) => Promise<unknown>;
    update: typeof mockUpdate;
    delete: typeof mockDelete;
    insert: typeof mockInsert;
    query: { profiles: { findFirst: ReturnType<typeof vi.fn> } };
  }
  const mockDb: MockDb = {
    transaction: vi.fn(async (fn: (tx: MockDb) => Promise<unknown>) => fn(mockDb)),
    update: mockUpdate,
    delete: mockDelete,
    insert: mockInsert,
    query: {
      profiles: {
        findFirst: vi.fn(async () => drizzleFindFirstQueue.shift() ?? null),
      },
    },
  };
  return { db: mockDb };
});

import { db } from "@playa-os/db/client";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { mergeAccounts } from "./merge-accounts";

const PRIMARY_ID = "primary-profile-1";
const DUPLICATE_ID = "duplicate-profile-1";

const primaryWithClerk = {
  id: PRIMARY_ID,
  orgId: "org-1",
  email: "primary@example.com",
  firstName: "Alice",
  lastName: "Smith",
  clerkUserId: "clerk-primary",
};

const primaryNoClerk = { ...primaryWithClerk, clerkUserId: null };

const duplicateWithClerk = {
  id: DUPLICATE_ID,
  orgId: "org-1",
  email: "duplicate@example.com",
  firstName: "Alicia",
  lastName: "Smith",
  clerkUserId: "clerk-duplicate",
};

const duplicateNoClerk = { ...duplicateWithClerk, clerkUserId: null };

function resetMocks() {
  drizzleFindFirstQueue.length = 0;
  mockDeleteUser.mockClear();
  mockUpdate.mockClear();
  mockDelete.mockClear();
  mockInsert.mockClear();
  vi.mocked(db.transaction).mockClear();
  vi.mocked(invalidate.adminProfiles).mockClear();
  vi.mocked(invalidate.adminAccounts).mockClear();
  vi.mocked(logError).mockClear();
}

describe("mergeAccounts", () => {
  beforeEach(resetMocks);

  it("throws when merging a profile with itself", async () => {
    await expect(mergeAccounts(PRIMARY_ID, PRIMARY_ID)).rejects.toThrow("Cannot merge a profile with itself");
  });

  it("throws when primary profile is not found in caller's org", async () => {
    drizzleFindFirstQueue.push(null, duplicateWithClerk);
    await expect(mergeAccounts(PRIMARY_ID, DUPLICATE_ID)).rejects.toThrow("Primary profile not found");
  });

  it("throws when duplicate profile is not found in caller's org", async () => {
    drizzleFindFirstQueue.push(primaryWithClerk, null);
    await expect(mergeAccounts(PRIMARY_ID, DUPLICATE_ID)).rejects.toThrow("Duplicate profile not found");
  });

  describe("only primary has Clerk auth (no transfer, no Clerk deletion)", () => {
    beforeEach(() => {
      drizzleFindFirstQueue.push(primaryWithClerk, duplicateNoClerk);
    });

    it("returns the correct result shape with clerkTransferred: false", async () => {
      const result = await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(result).toEqual({
        clerkTransferred: false,
        primaryProfileId: PRIMARY_ID,
        mergedProfileEmail: "duplicate@example.com",
      });
    });

    it("runs a DB transaction", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(db.transaction).toHaveBeenCalledOnce();
    });

    it("does not call clerk.users.deleteUser when duplicate has no clerkUserId", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(mockDeleteUser).not.toHaveBeenCalled();
    });

    it("invalidates admin caches on success", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(invalidate.adminProfiles).toHaveBeenCalled();
      expect(invalidate.adminAccounts).toHaveBeenCalled();
    });
  });

  describe("both have Clerk auth (primary keeps its own, duplicate Clerk user deleted)", () => {
    beforeEach(() => {
      drizzleFindFirstQueue.push(primaryWithClerk, duplicateWithClerk);
    });

    it("returns clerkTransferred: false", async () => {
      const result = await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(result.clerkTransferred).toBe(false);
    });

    it("deletes the duplicate Clerk user after the DB transaction", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(mockDeleteUser).toHaveBeenCalledWith("clerk-duplicate");
    });

    it("does not call update (no reassignment needed — primary already has clerkUserId)", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(mockUpdate).not.toHaveBeenCalled();
    });
  });

  describe("identity transfer — duplicate has Clerk, primary does not", () => {
    beforeEach(() => {
      drizzleFindFirstQueue.push(primaryNoClerk, duplicateWithClerk);
    });

    it("returns clerkTransferred: true", async () => {
      const result = await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(result.clerkTransferred).toBe(true);
    });

    it("does NOT delete the duplicate Clerk user (it is being transferred to primary)", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(mockDeleteUser).not.toHaveBeenCalled();
    });

    it("calls update twice to clear then reassign clerkUserId (avoids unique constraint collision)", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(mockUpdate).toHaveBeenCalledTimes(2);
    });
  });

  describe("Clerk delete failure — DB merge already committed", () => {
    it("logs the error and re-throws with a user-facing message", async () => {
      drizzleFindFirstQueue.push(primaryWithClerk, duplicateWithClerk);
      mockDeleteUser.mockRejectedValueOnce(new Error("Clerk API down"));

      await expect(mergeAccounts(PRIMARY_ID, DUPLICATE_ID)).rejects.toThrow(
        "The profile merge completed, but deleting the duplicate Clerk account failed",
      );
      expect(logError).toHaveBeenCalled();
    });

    it("invalidates caches when Clerk deletion throws after the DB merge commits", async () => {
      drizzleFindFirstQueue.push(primaryWithClerk, duplicateWithClerk);
      mockDeleteUser.mockRejectedValueOnce(new Error("Clerk API down"));

      await expect(mergeAccounts(PRIMARY_ID, DUPLICATE_ID)).rejects.toThrow();
      expect(invalidate.adminProfiles).toHaveBeenCalled();
      expect(invalidate.adminAccounts).toHaveBeenCalled();
    });
  });

  describe("transaction atomicity — errors inside transaction propagate out", () => {
    it("propagates an audit log insert failure; delete ran first (Drizzle rolls it back)", async () => {
      drizzleFindFirstQueue.push(primaryWithClerk, duplicateNoClerk);
      mockInsert.mockImplementationOnce(() => ({
        values: vi.fn().mockRejectedValue(new Error("audit log insert failed")),
      }));

      await expect(mergeAccounts(PRIMARY_ID, DUPLICATE_ID)).rejects.toThrow("audit log insert failed");
      // The delete was attempted before the failing insert — Drizzle's real transaction
      // rolls it back. Unit tests can't verify DB rollback; they verify ordering + propagation.
      expect(mockDelete).toHaveBeenCalledOnce();
      expect(invalidate.adminProfiles).not.toHaveBeenCalled();
    });
  });
});
