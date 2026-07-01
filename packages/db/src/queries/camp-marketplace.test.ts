import { beforeEach, describe, expect, it, vi } from "vitest";

const mockCheckPlanLimit = vi.hoisted(() => vi.fn());
const insertValues = vi.hoisted(() => [] as unknown[]);
const insertCalled = vi.hoisted(() => vi.fn());
const whereArgs = vi.hoisted(() => [] as unknown[]);
const selectCalled = vi.hoisted(() => vi.fn());
const listRows = vi.hoisted(() => [
  {
    id: "c1",
    category: "for_sale",
    subcategory: null,
    title: "Tent",
    body: "spare",
    price: null,
    location: null,
    createdAt: "2026-01-01T00:00:00Z",
  },
]);

vi.mock("../plan-limits", () => ({
  checkPlanLimit: (...args: unknown[]) => mockCheckPlanLimit(...args),
}));

vi.mock("../client", () => {
  const selectChain: Record<string, unknown> = {};
  selectChain.from = () => selectChain;
  selectChain.where = (predicate: unknown) => {
    whereArgs.push(predicate);
    return selectChain;
  };
  selectChain.orderBy = () => selectChain;
  selectChain.limit = () => selectChain;
  selectChain.offset = () => Promise.resolve(listRows);
  const insertChain = {
    values: (v: unknown) => {
      insertValues.push(v);
      return insertChain;
    },
    returning: () => Promise.resolve([{ id: "camp-new-id" }]),
  };
  const mockTx = {
    insert: () => {
      insertCalled();
      return insertChain;
    },
    select: () => {
      selectCalled();
      return selectChain;
    },
  };
  return { dbRls: { rls: (_token: unknown, fn: (tx: unknown) => unknown) => fn(mockTx) } };
});

import { createCampListing, listCampListings } from "./camp-marketplace";

const CTX = { supabaseUserId: "22222222-2222-4222-8222-222222222222", orgId: "11111111-1111-4111-8111-111111111111" };

beforeEach(() => {
  insertValues.length = 0;
  whereArgs.length = 0;
  vi.clearAllMocks();
  mockCheckPlanLimit.mockResolvedValue(undefined);
});

describe("createCampListing", () => {
  it("gates on campScopedMarketplace, then inserts a scope='camp' row bound to the org + user", async () => {
    const res = await createCampListing(CTX, {
      category: "for_sale",
      title: "Tent",
      body: "spare",
      replyEmail: "a@b.com",
    });
    expect(res).toEqual({ id: "camp-new-id" });
    expect(mockCheckPlanLimit).toHaveBeenCalledWith(CTX.orgId, "campScopedMarketplace");
    expect(insertValues[0]).toMatchObject({
      scope: "camp",
      orgId: CTX.orgId,
      userId: CTX.supabaseUserId,
      category: "for_sale",
      title: "Tent",
    });
  });

  it("does not insert when the plan gate rejects", async () => {
    mockCheckPlanLimit.mockRejectedValueOnce(new Error("PLAN_LIMIT"));
    await expect(
      createCampListing(CTX, { category: "for_sale", title: "x", body: "y", replyEmail: "a@b.com" }),
    ).rejects.toThrow("PLAN_LIMIT");
    expect(insertCalled).not.toHaveBeenCalled();
  });
});

describe("listCampListings", () => {
  it("gates, runs a filtered SELECT, and returns the camp's listings", async () => {
    const rows = await listCampListings(CTX, { category: "for_sale" });
    expect(mockCheckPlanLimit).toHaveBeenCalledWith(CTX.orgId, "campScopedMarketplace");
    // The read must go through the scope/org-filtered path — not an unfiltered select.
    expect(selectCalled).toHaveBeenCalled();
    expect(whereArgs.length).toBeGreaterThan(0);
    expect(whereArgs[0]).toBeDefined();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe("c1");
  });

  it("propagates the plan-gate rejection", async () => {
    mockCheckPlanLimit.mockRejectedValueOnce(new Error("PLAN_LIMIT"));
    await expect(listCampListings(CTX)).rejects.toThrow("PLAN_LIMIT");
  });
});
