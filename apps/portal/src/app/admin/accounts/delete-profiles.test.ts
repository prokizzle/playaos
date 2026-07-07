import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDeleteReturning } = vi.hoisted(() => {
  const mockDeleteReturning = vi.fn().mockResolvedValue([]);
  return { mockDeleteReturning };
});

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-1",
    userId: "admin-1",
    clerkUserId: "clerk-admin-1",
    role: "admin",
    email: "admin@example.com",
  }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    delete: vi.fn(() => ({
      where: vi.fn(() => ({
        returning: mockDeleteReturning,
      })),
    })),
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    adminProfiles: vi.fn(),
    adminAccounts: vi.fn(),
  },
}));

import { dbAdmin } from "@playa-os/db/client";
import { invalidate } from "@playa-os/portal-infra/cache";

import { deleteProfiles } from "./delete-profiles";

const ORPHAN_1 = "orphan-profile-1";
const ORPHAN_2 = "orphan-profile-2";

function resetMocks() {
  mockDeleteReturning.mockReset();
  mockDeleteReturning.mockResolvedValue([]);
  vi.mocked(dbAdmin.delete).mockClear();
  vi.mocked(invalidate.adminProfiles).mockClear();
  vi.mocked(invalidate.adminAccounts).mockClear();
}

describe("deleteProfiles", () => {
  beforeEach(resetMocks);

  it("returns {deleted: 0} immediately for an empty array without touching the DB", async () => {
    const result = await deleteProfiles([]);
    expect(result).toEqual({ deleted: 0 });
    expect(dbAdmin.delete).not.toHaveBeenCalled();
  });

  it("returns the count of rows actually deleted", async () => {
    mockDeleteReturning.mockResolvedValue([{ id: ORPHAN_1 }, { id: ORPHAN_2 }]);
    const result = await deleteProfiles([ORPHAN_1, ORPHAN_2]);
    expect(result).toEqual({ deleted: 2 });
  });

  it("returns {deleted: 0} when the DB WHERE clause matches no rows (non-orphans filtered out)", async () => {
    mockDeleteReturning.mockResolvedValue([]); // DB rejected all rows (e.g. they have real names)
    const result = await deleteProfiles([ORPHAN_1]);
    expect(result).toEqual({ deleted: 0 });
  });

  it("returns the actual deleted count even when fewer rows match than were requested", async () => {
    mockDeleteReturning.mockResolvedValue([{ id: ORPHAN_1 }]); // only one was a true orphan
    const result = await deleteProfiles([ORPHAN_1, ORPHAN_2]);
    expect(result).toEqual({ deleted: 1 });
  });

  it("calls dbAdmin.delete once regardless of how many profile IDs are passed", async () => {
    mockDeleteReturning.mockResolvedValue([{ id: ORPHAN_1 }, { id: ORPHAN_2 }]);
    await deleteProfiles([ORPHAN_1, ORPHAN_2]);
    expect(dbAdmin.delete).toHaveBeenCalledOnce();
  });

  it("invalidates admin caches after deletion", async () => {
    mockDeleteReturning.mockResolvedValue([{ id: ORPHAN_1 }]);
    await deleteProfiles([ORPHAN_1]);
    expect(invalidate.adminProfiles).toHaveBeenCalled();
    expect(invalidate.adminAccounts).toHaveBeenCalled();
  });

  it("still invalidates caches when zero rows are deleted", async () => {
    mockDeleteReturning.mockResolvedValue([]);
    await deleteProfiles([ORPHAN_1]);
    expect(invalidate.adminProfiles).toHaveBeenCalled();
    expect(invalidate.adminAccounts).toHaveBeenCalled();
  });
});
