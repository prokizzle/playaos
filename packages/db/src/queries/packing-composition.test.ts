import { describe, expect, it, vi } from "vitest";

vi.mock("./shelter-preference", () => ({ resolveShelterType: vi.fn().mockResolvedValue("shiftpod") }));

// .from(...) needs three exits: .where() for the hides/personal/status reads, .orderBy()
// for the template read, and .innerJoin(...).where() for the camp-add read (the only one
// that joins to resolve a category name from categoryId).
vi.mock("../client", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(async () => []),
        orderBy: vi.fn(async () => []),
        innerJoin: vi.fn(() => ({ where: vi.fn(async () => []) })),
      })),
    })),
  },
}));

import { getResolvedPackingList } from "./packing-composition";

describe("getResolvedPackingList", () => {
  it("passes the caller's org into the shelter resolver, not just their user id", async () => {
    // Without this, a caller active in two orgs could have org A's packing list filtered
    // by a shelter assignment from org B — the leak Task 6's review caught.
    const { resolveShelterType } = await import("./shelter-preference");
    await getResolvedPackingList({ supabaseUserId: "u1", orgId: "o1", year: 2026 });
    expect(resolveShelterType).toHaveBeenCalledWith(
      expect.objectContaining({ supabaseUserId: "u1", orgId: "o1", year: 2026 }),
    );
  });

  it("returns an empty list rather than throwing for an anonymous caller with no org", async () => {
    await expect(getResolvedPackingList({ year: 2026 })).resolves.toEqual([]);
  });
});
