import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFlaggedRows: unknown[] = [];
const mockUpdateSet = vi.fn(() => ({ where: () => Promise.resolve(undefined) }));
const mockDeleteWhere = vi.fn(() => Promise.resolve(undefined));
const mockTx = {
  update: () => ({ set: mockUpdateSet }),
  delete: () => ({ where: mockDeleteWhere }),
};

vi.mock("../client", () => ({
  db: {
    transaction: (cb: (tx: unknown) => unknown) => cb(mockTx),
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            groupBy: () => ({
              orderBy: () => ({ limit: () => Promise.resolve(mockFlaggedRows) }),
            }),
          }),
        }),
      }),
    }),
  },
}));

import { getFlaggedListings, moderateListing } from "./marketplace-moderation";

beforeEach(() => {
  mockFlaggedRows.length = 0;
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
  it("restore sets the listing active and clears its flags", async () => {
    await moderateListing("l1", "restore");
    expect(mockUpdateSet).toHaveBeenCalledWith({ status: "active" });
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
  });

  it("remove sets the listing removed and leaves flags intact", async () => {
    await moderateListing("l1", "remove");
    expect(mockUpdateSet).toHaveBeenCalledWith({ status: "removed" });
    expect(mockDeleteWhere).not.toHaveBeenCalled();
  });
});
