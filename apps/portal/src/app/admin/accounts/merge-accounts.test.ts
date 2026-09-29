import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock factories are hoisted — any variables they reference must be hoisted too.
const { mockDeleteUser, mockUpdate, mockUpdateSet, mockDelete, mockInsert, drizzleFindFirstQueue } = vi.hoisted(() => {
  const mockDeleteUser = vi.fn().mockResolvedValue({ data: {}, error: null });
  const mockUpdateSet = vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) }));
  const mockUpdate = vi.fn(() => ({ set: mockUpdateSet }));
  const mockDelete = vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) }));
  const mockInsert = vi.fn(() => ({ values: vi.fn().mockResolvedValue([]) }));
  const drizzleFindFirstQueue: unknown[] = [];
  return { mockDeleteUser, mockUpdate, mockUpdateSet, mockDelete, mockInsert, drizzleFindFirstQueue };
});

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  addBreadcrumb: vi.fn(),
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

// Mock portal auth
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-1",
    userId: "admin-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

// Mock Supabase Admin client
vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    auth: {
      admin: { deleteUser: mockDeleteUser },
    },
  })),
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
  return { dbAdmin: mockDb };
});

import { dbAdmin } from "@playa-os/db/client";
import { duesPayments } from "@playa-os/db/schema";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { mergeAccounts } from "./merge-accounts";

const PRIMARY_ID = "primary-profile-1";
const DUPLICATE_ID = "duplicate-profile-1";

const primaryWithAuth = {
  id: PRIMARY_ID,
  orgId: "org-1",
  email: "primary@example.com",
  firstName: "Alice",
  lastName: "Smith",
  supabaseUserId: "supabase-primary",
};

const primaryNoAuth = { ...primaryWithAuth, supabaseUserId: null };

const duplicateWithAuth = {
  id: DUPLICATE_ID,
  orgId: "org-1",
  email: "duplicate@example.com",
  firstName: "Alicia",
  lastName: "Smith",
  supabaseUserId: "supabase-duplicate",
};

const duplicateNoAuth = { ...duplicateWithAuth, supabaseUserId: null };

function resetMocks() {
  drizzleFindFirstQueue.length = 0;
  mockDeleteUser.mockClear();
  mockUpdate.mockClear();
  mockUpdateSet.mockClear();
  mockDelete.mockClear();
  mockInsert.mockClear();
  vi.mocked(dbAdmin.transaction).mockClear();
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
    drizzleFindFirstQueue.push(null, duplicateWithAuth);
    await expect(mergeAccounts(PRIMARY_ID, DUPLICATE_ID)).rejects.toThrow("Primary profile not found");
  });

  it("throws when duplicate profile is not found in caller's org", async () => {
    drizzleFindFirstQueue.push(primaryWithAuth, null);
    await expect(mergeAccounts(PRIMARY_ID, DUPLICATE_ID)).rejects.toThrow("Duplicate profile not found");
  });

  describe("only primary has Supabase auth (no transfer, no Supabase deletion)", () => {
    beforeEach(() => {
      drizzleFindFirstQueue.push(primaryWithAuth, duplicateNoAuth);
    });

    it("returns the correct result shape with authTransferred: false", async () => {
      const result = await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(result).toEqual({
        authTransferred: false,
        primaryProfileId: PRIMARY_ID,
        mergedProfileEmail: "duplicate@example.com",
      });
    });

    it("runs a DB transaction", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(dbAdmin.transaction).toHaveBeenCalledOnce();
    });

    it("does not call auth user deletion when duplicate has no supabaseUserId", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(mockDeleteUser).not.toHaveBeenCalled();
    });

    it("invalidates admin caches on success", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(invalidate.adminProfiles).toHaveBeenCalled();
      expect(invalidate.adminAccounts).toHaveBeenCalled();
    });
  });

  describe("both have Supabase auth (primary keeps its own, duplicate Supabase user deleted)", () => {
    beforeEach(() => {
      drizzleFindFirstQueue.push(primaryWithAuth, duplicateWithAuth);
    });

    it("returns authTransferred: false", async () => {
      const result = await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(result.authTransferred).toBe(false);
    });

    it("deletes the duplicate Supabase user after the DB transaction", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(mockDeleteUser).toHaveBeenCalledWith("supabase-duplicate");
    });

    it("reassigns dues attribution from the duplicate to the primary", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      // Only the dues reassignment update runs — the primary already has supabaseUserId.
      expect(mockUpdate).toHaveBeenCalledWith(duesPayments);
      expect(mockUpdateSet).toHaveBeenCalledWith({ userId: PRIMARY_ID });
    });
  });

  describe("identity transfer — duplicate has Supabase, primary does not", () => {
    beforeEach(() => {
      drizzleFindFirstQueue.push(primaryNoAuth, duplicateWithAuth);
    });

    it("returns authTransferred: true", async () => {
      const result = await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(result.authTransferred).toBe(true);
    });

    it("does NOT delete the duplicate Supabase user (it is being transferred to primary)", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      expect(mockDeleteUser).not.toHaveBeenCalled();
    });

    it("clears then reassigns supabaseUserId (avoiding the unique constraint) and reassigns dues", async () => {
      await mergeAccounts(PRIMARY_ID, DUPLICATE_ID);
      // clear duplicate supabaseUserId, set primary supabaseUserId, reassign dues.
      expect(mockUpdate).toHaveBeenCalledTimes(3);
      expect(mockUpdateSet).toHaveBeenCalledWith({ userId: PRIMARY_ID });
    });
  });

  describe("Supabase delete failure — DB merge already committed", () => {
    it("logs the error and re-throws with a user-facing message", async () => {
      drizzleFindFirstQueue.push(primaryWithAuth, duplicateWithAuth);
      mockDeleteUser.mockRejectedValueOnce(new Error("Supabase API down"));

      await expect(mergeAccounts(PRIMARY_ID, DUPLICATE_ID)).rejects.toThrow(
        "The profile merge completed, but deleting the duplicate auth account failed",
      );
      expect(logError).toHaveBeenCalled();
    });

    it("invalidates caches when Supabase deletion throws after the DB merge commits", async () => {
      drizzleFindFirstQueue.push(primaryWithAuth, duplicateWithAuth);
      mockDeleteUser.mockRejectedValueOnce(new Error("Supabase API down"));

      await expect(mergeAccounts(PRIMARY_ID, DUPLICATE_ID)).rejects.toThrow();
      expect(invalidate.adminProfiles).toHaveBeenCalled();
      expect(invalidate.adminAccounts).toHaveBeenCalled();
    });
  });

  describe("transaction atomicity — errors inside transaction propagate out", () => {
    it("propagates an audit log insert failure; delete ran first (Drizzle rolls it back)", async () => {
      drizzleFindFirstQueue.push(primaryWithAuth, duplicateNoAuth);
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
