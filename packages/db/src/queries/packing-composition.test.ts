import { describe, expect, it, vi } from "vitest";

vi.mock("./shelter-preference", () => ({ resolveShelterType: vi.fn().mockResolvedValue("shiftpod") }));

const { mockOnConflictDoNothing, mockOnConflictDoUpdate, mockDeleteWhere } = vi.hoisted(() => ({
  mockOnConflictDoNothing: vi.fn(async () => undefined),
  mockOnConflictDoUpdate: vi.fn(async () => undefined),
  mockDeleteWhere: vi.fn(async () => undefined),
}));

// .from(...) needs three exits: .where() for the hides/personal/status reads, .orderBy()
// for the template read, and .innerJoin(...).where() for the camp-add read (the only one
// that joins to resolve a category name from categoryId). .insert(...).values(...) needs
// both conflict strategies since hidePackingItem/setPackingItemStatus each use one.
vi.mock("../client", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(async () => []),
        orderBy: vi.fn(async () => []),
        innerJoin: vi.fn(() => ({ where: vi.fn(async () => []) })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn((values: unknown) => ({
        onConflictDoNothing: (opts: unknown) => mockOnConflictDoNothing(values, opts),
        onConflictDoUpdate: (opts: unknown) => mockOnConflictDoUpdate(values, opts),
      })),
    })),
    delete: vi.fn(() => ({
      where: (condition: unknown) => mockDeleteWhere(condition),
    })),
  },
}));

import {
  getResolvedPackingList,
  hidePackingItem,
  setPackingItemStatus,
  unhidePackingItem,
} from "./packing-composition";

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

describe("hidePackingItem", () => {
  it("upserts a hide row, ignoring a duplicate rather than erroring", async () => {
    await hidePackingItem("u1", "water/reusable-water-bottle");
    expect(mockOnConflictDoNothing).toHaveBeenCalledWith(
      { supabaseUserId: "u1", slug: "water/reusable-water-bottle" },
      expect.objectContaining({ target: expect.any(Array) }),
    );
  });
});

describe("unhidePackingItem", () => {
  it("deletes the caller's hide row for the slug", async () => {
    await unhidePackingItem("u1", "water/reusable-water-bottle");
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
  });
});

describe("setPackingItemStatus", () => {
  it("upserts the status, updating on conflict rather than erroring on a second call", async () => {
    await setPackingItemStatus("u1", "water/reusable-water-bottle", 2026, "packed");
    expect(mockOnConflictDoUpdate).toHaveBeenCalledWith(
      { supabaseUserId: "u1", slug: "water/reusable-water-bottle", year: 2026, status: "packed" },
      expect.objectContaining({
        target: expect.any(Array),
        set: expect.objectContaining({ status: "packed" }),
      }),
    );
  });
});
