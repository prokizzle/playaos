import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDeleteReturning } = vi.hoisted(() => {
  const mockDeleteReturning = vi.fn().mockResolvedValue([]);
  return { mockDeleteReturning };
});

vi.mock("@/lib/auth/clerk");

vi.mock("@/lib/drizzle", () => ({
  db: {
    delete: vi.fn(() => ({
      where: vi.fn(() => ({
        returning: mockDeleteReturning,
      })),
    })),
  },
}));

vi.mock("@/lib/cache/invalidate", () => ({
  invalidate: {
    adminProfiles: vi.fn(),
    adminAccounts: vi.fn(),
  },
}));

import { invalidate } from "@/lib/cache/invalidate";
import { db } from "@/lib/drizzle";

import { deleteProfiles } from "./delete-profiles";

const ORPHAN_1 = "orphan-profile-1";
const ORPHAN_2 = "orphan-profile-2";

function resetMocks() {
  mockDeleteReturning.mockReset();
  mockDeleteReturning.mockResolvedValue([]);
  vi.mocked(db.delete).mockClear();
  vi.mocked(invalidate.adminProfiles).mockClear();
  vi.mocked(invalidate.adminAccounts).mockClear();
}

describe("deleteProfiles", () => {
  beforeEach(resetMocks);

  it("returns {deleted: 0} immediately for an empty array without touching the DB", async () => {
    const result = await deleteProfiles([]);
    expect(result).toEqual({ deleted: 0 });
    expect(db.delete).not.toHaveBeenCalled();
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

  it("calls db.delete once regardless of how many profile IDs are passed", async () => {
    mockDeleteReturning.mockResolvedValue([{ id: ORPHAN_1 }, { id: ORPHAN_2 }]);
    await deleteProfiles([ORPHAN_1, ORPHAN_2]);
    expect(db.delete).toHaveBeenCalledOnce();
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
