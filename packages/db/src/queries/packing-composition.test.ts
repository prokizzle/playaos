import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./shelter-preference", () => ({ resolveShelterType: vi.fn().mockResolvedValue("shiftpod") }));

const { mockOnConflictDoNothing, mockOnConflictDoUpdate, mockDeleteWhere, mockTemplateItemsWhere, mockJoinsWhere } =
  vi.hoisted(() => ({
    mockOnConflictDoNothing: vi.fn(async () => undefined),
    mockOnConflictDoUpdate: vi.fn(async () => undefined),
    mockDeleteWhere: vi.fn(async () => undefined),
    // Captures the condition passed to packingTemplateItems' `.where(...)` so tests can assert
    // whether the caller's joined sources widened it beyond the plain curated-only filter.
    mockTemplateItemsWhere: vi.fn((_condition: unknown) => [] as unknown[]),
    // Controls what packingTemplateSourceJoinsUser's `.where(...)` returns, so tests can
    // simulate a caller who has joined a source (default: none joined).
    mockJoinsWhere: vi.fn(() => [] as unknown[]),
  }));

/**
 * `.where(...)` on a template-items or joins-table select is used two ways in
 * packing-composition.ts: terminal (hides/personal/status/joins reads — awaited directly) and
 * chained into `.orderBy(...)` (the two template-items reads, in getPackingTemplate and the
 * `base` fetch inside getResolvedPackingList). A plain Promise supports both: `await` resolves
 * it directly, and `.orderBy` is just a normal method that happens to live on the object.
 */
function whereResult(rows: unknown[] = []) {
  const promise = Promise.resolve(rows) as Promise<unknown[]> & { orderBy: () => Promise<unknown[]> };
  promise.orderBy = async () => rows;
  return promise;
}

vi.mock("../client", async () => {
  // Real (unmocked) schema module, so these table objects are reference-equal to the ones
  // packing-composition.ts imports — lets `.from(table)` below dispatch per table.
  const { packingTemplateItems, packingTemplateSourceJoinsUser } = await import("../schema/packing-template");
  return {
    dbAdmin: {
      select: vi.fn(() => ({
        from: vi.fn((table: unknown) => {
          if (table === packingTemplateItems) {
            return { where: (condition: unknown) => whereResult(mockTemplateItemsWhere(condition)) };
          }
          if (table === packingTemplateSourceJoinsUser) {
            return { where: () => mockJoinsWhere() };
          }
          return {
            where: vi.fn(() => whereResult([])),
            innerJoin: vi.fn(() => ({ where: vi.fn(async () => []) })),
          };
        }),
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
  };
});

import { eq, inArray, or } from "drizzle-orm";

import { packingTemplateItems } from "../schema/packing-template";
import {
  campItemIdFromSlug,
  getPackingTemplate,
  getResolvedPackingList,
  hidePackingItem,
  joinPackingSource,
  leavePackingSource,
  listPackingSources,
  personalItemIdFromSlug,
  setPackingItemStatus,
  toPackingItemCard,
  unhidePackingItem,
} from "./packing-composition";

beforeEach(() => {
  vi.clearAllMocks();
});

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

  it("widens the base query to curated-or-joined sources once the caller has joined one", async () => {
    mockJoinsWhere.mockReturnValueOnce([{ sourceList: "community" }]);
    await getResolvedPackingList({ supabaseUserId: "u1", orgId: "o1", year: 2026 });

    expect(mockTemplateItemsWhere).toHaveBeenCalledTimes(1);
    const condition = mockTemplateItemsWhere.mock.calls[0]?.[0];
    expect(condition).toEqual(
      or(eq(packingTemplateItems.sourceList, "curated"), inArray(packingTemplateItems.sourceList, ["community"])),
    );
  });
});

describe("getPackingTemplate", () => {
  it("resolves without throwing now that the base query carries an explicit curated-only filter", async () => {
    await expect(getPackingTemplate(null)).resolves.toEqual([]);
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

describe("joinPackingSource", () => {
  it("upserts a join row, ignoring a duplicate rather than erroring", async () => {
    await joinPackingSource("u1", "community");
    expect(mockOnConflictDoNothing).toHaveBeenCalledWith(
      { supabaseUserId: "u1", sourceList: "community" },
      expect.objectContaining({ target: expect.any(Array) }),
    );
  });
});

describe("leavePackingSource", () => {
  it("deletes the caller's join row for the source", async () => {
    await leavePackingSource("u1", "community");
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
  });
});

describe("listPackingSources", () => {
  it("reports every joinable source as not joined when the caller has joined none", async () => {
    await expect(listPackingSources("u1")).resolves.toEqual([{ source: "community", joined: false }]);
  });
});

describe("toPackingItemCard", () => {
  it("builds an interactive packing_item card", () => {
    const card = toPackingItemCard(
      {
        slug: "water/bottle",
        category: "Water",
        name: "Bottle",
        notes: null,
        shelters: [],
        qty: null,
        unit: null,
        source: null,
        contested: null,
        sortOrder: 1,
        layer: "global",
        status: "need",
        memberNotes: null,
      },
      2026,
    );
    expect(card).toMatchObject({
      kind: "packing_item",
      slug: "water/bottle",
      status: "need",
      year: 2026,
      actions: ["have", "need", "nope", "packed", "camp_has", "hide"],
    });
  });

  it("clears actions when hidden", () => {
    const card = toPackingItemCard(
      {
        slug: "x",
        category: "C",
        name: "N",
        notes: null,
        shelters: [],
        qty: null,
        unit: null,
        source: null,
        contested: null,
        sortOrder: 0,
        layer: "global",
        status: null,
        memberNotes: null,
      },
      2026,
      { hidden: true },
    );
    expect(card.hidden).toBe(true);
    expect(card.actions).toEqual([]);
  });
});

describe("synthetic packing slugs", () => {
  it("extracts camp and personal ids and rejects base slugs", () => {
    expect(campItemIdFromSlug("camp:abc")).toBe("abc");
    expect(personalItemIdFromSlug("me:abc")).toBe("abc");
    expect(campItemIdFromSlug("shelter-setup/rebar-caps")).toBeNull();
    expect(personalItemIdFromSlug("shelter-setup/rebar-caps")).toBeNull();
  });
});
