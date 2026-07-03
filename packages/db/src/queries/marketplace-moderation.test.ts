import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFlaggedRows: unknown[] = [];
const mockStaffRows: unknown[] = [];
const mockUpdatedRows: unknown[] = []; // rows the moderation UPDATE affected (drives the boolean result)
const mockUpdateSet = vi.fn(() => ({ where: () => ({ returning: () => Promise.resolve(mockUpdatedRows) }) }));
const mockDeleteWhere = vi.fn(() => Promise.resolve(undefined));
const mockTx = {
  update: () => ({ set: mockUpdateSet }),
  delete: () => ({ where: mockDeleteWhere }),
};

vi.mock("../client", () => ({
  dbAdmin: {
    transaction: (cb: (tx: unknown) => unknown) => cb(mockTx),
    select: () => ({
      from: () => ({
        // getFlaggedListings: from → innerJoin → where → groupBy → orderBy → limit
        innerJoin: () => ({
          where: () => ({
            groupBy: () => ({
              orderBy: () => ({ limit: () => Promise.resolve(mockFlaggedRows) }),
            }),
          }),
        }),
        // isPlatformStaff: from → where → limit
        where: () => ({ limit: () => Promise.resolve(mockStaffRows) }),
      }),
    }),
  },
}));

import { getFlaggedListings, isPlatformStaff, moderateListing } from "./marketplace-moderation";

beforeEach(() => {
  mockFlaggedRows.length = 0;
  mockStaffRows.length = 0;
  mockUpdatedRows.length = 0;
  mockUpdatedRows.push({ id: "l1" }); // default: the update affected a row
  mockUpdateSet.mockClear();
  mockDeleteWhere.mockClear();
});

describe("getFlaggedListings", () => {
  it("slices to the limit and reports truncation when the cap is hit", async () => {
    mockFlaggedRows.push({ id: "a" }, { id: "b" }, { id: "c" }); // limit+1 rows returned
    const { items, truncated } = await getFlaggedListings(2);
    expect(items).toHaveLength(2);
    expect(truncated).toBe(true);
  });

  it("is not truncated when the result is under the cap", async () => {
    mockFlaggedRows.push({ id: "a" }, { id: "b" });
    const { items, truncated } = await getFlaggedListings(5);
    expect(items).toHaveLength(2);
    expect(truncated).toBe(false);
  });
});

describe("moderateListing", () => {
  it("restore sets the listing active, clears its flags, and reports the change", async () => {
    const changed = await moderateListing("l1", "restore");
    expect(mockUpdateSet).toHaveBeenCalledWith({ status: "active" });
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    expect(changed).toBe(true);
  });

  it("remove sets the listing removed and leaves flags intact", async () => {
    const changed = await moderateListing("l1", "remove");
    expect(mockUpdateSet).toHaveBeenCalledWith({ status: "removed" });
    expect(mockDeleteWhere).not.toHaveBeenCalled();
    expect(changed).toBe(true);
  });

  it("returns false and clears no flags when the update matched no row (e.g. restore of a non-hidden listing)", async () => {
    mockUpdatedRows.length = 0; // update affected nothing
    const changed = await moderateListing("l1", "restore");
    expect(changed).toBe(false);
    expect(mockDeleteWhere).not.toHaveBeenCalled();
  });
});

describe("isPlatformStaff", () => {
  it("is true when the user has a platform_staff row", async () => {
    mockStaffRows.push({ id: "staff-1" });
    expect(await isPlatformStaff("staff-1")).toBe(true);
  });

  it("is false when the user has no platform_staff row", async () => {
    expect(await isPlatformStaff("nobody")).toBe(false);
  });
});
