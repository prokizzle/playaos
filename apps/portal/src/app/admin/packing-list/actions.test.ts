import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Admin packing CRUD was repointed at the composed list in #1890, but these server
 * actions still write camp-layer rows (packing_list_categories / packing_list_items).
 * They had no direct tests — only page-auth coverage on the read path.
 *
 * The high-risk paths are:
 * - createItem / updateItem call assertCategoryBelongsToOrg before writing, so a
 *   crafted categoryId cannot link camp items to another tenant's category.
 * - deleteCategory refuses when items remain (ConflictError), not just in the UI.
 * - Every mutation scopes by orgId on both the guard lookup and the write.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    category: null as { id: string } | null,
    categoryItem: null as { id: string } | null,
    writes: [] as { op: "insert" | "update" | "delete"; table: string; values?: unknown; condition?: unknown }[],
    categoryLookups: [] as unknown[],
    itemLookups: [] as unknown[],
  };
  return {
    state,
    mockRequireAdminContext: vi.fn(),
    mockInvalidateAdminPackingList: vi.fn(),
  };
});

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      packingListCategories: {
        findFirst: vi.fn(async (args: { where: unknown }) => {
          h.state.categoryLookups.push(args.where);
          return h.state.category;
        }),
      },
      packingListItems: {
        findFirst: vi.fn(async (args: { where: unknown }) => {
          h.state.itemLookups.push(args.where);
          return h.state.categoryItem;
        }),
      },
    },
    insert: (table: unknown) => ({
      values: async (values: unknown) => {
        h.state.writes.push({ op: "insert", table: String((table as { __table?: string }).__table ?? table), values });
      },
    }),
    update: (table: unknown) => ({
      set: (values: unknown) => ({
        where: async (condition: unknown) => {
          h.state.writes.push({
            op: "update",
            table: String((table as { __table?: string }).__table ?? table),
            values,
            condition,
          });
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: async (condition: unknown) => {
        h.state.writes.push({
          op: "delete",
          table: String((table as { __table?: string }).__table ?? table),
          condition,
        });
      },
    }),
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminPackingList: h.mockInvalidateAdminPackingList },
}));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
}));

import { createCategory, createItem, deleteCategory, deleteItem, updateCategory, updateItem } from "./actions";

function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) boundValues(sub, out);
  else if (c.type === "eq") out.push(c.right);
  return out;
}

// Captures (left, right) pairs so assertions can prove the org predicate is
// bound to the table's orgId column, not just that the orgId literal appears
// somewhere on the right-hand side.
function boundPairs(condition: unknown, out: Array<[string, unknown]> = []): Array<[string, unknown]> {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) boundPairs(sub, out);
  else if (c.type === "eq") out.push([String(c.left), c.right]);
  return out;
}

function form(fields: Record<string, string | null>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== null) fd.set(k, v);
  return fd;
}

describe("admin packing-list actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.state.writes.length = 0;
    h.state.categoryLookups.length = 0;
    h.state.itemLookups.length = 0;
    h.state.category = { id: "cat-1" };
    h.state.categoryItem = null;
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  });

  describe("createCategory", () => {
    it("requires admin context", async () => {
      h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

      const result = await createCategory(form({ name: "Shelter", sortOrder: "1" }));

      expect(result.success).toBe(false);
      expect(h.state.writes).toHaveLength(0);
    });

    it("inserts with the caller org and revalidates", async () => {
      const result = await createCategory(form({ name: "Shelter", sortOrder: "2" }));

      expect(result.success).toBe(true);
      expect(h.state.writes[0]).toMatchObject({
        op: "insert",
        table: "packingListCategories",
        values: { name: "Shelter", sortOrder: 2, orgId: "org-1" },
      });
      expect(h.mockInvalidateAdminPackingList).toHaveBeenCalledOnce();
    });
  });

  describe("updateCategory", () => {
    it("scopes the update to the caller org", async () => {
      await updateCategory(form({ id: "cat-1", name: "Kitchen", sortOrder: "0" }));

      const condition = h.state.writes[0]?.condition;
      expect(boundValues(condition)).toEqual(expect.arrayContaining(["cat-1", "org-1"]));
      expect(boundPairs(condition)).toEqual(expect.arrayContaining([["packingListCategories.orgId", "org-1"]]));
      expect(h.mockInvalidateAdminPackingList).toHaveBeenCalledOnce();
    });
  });

  describe("deleteCategory", () => {
    it("refuses when the category still has items", async () => {
      h.state.categoryItem = { id: "item-1" };

      const result = await deleteCategory("cat-1");

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/still has items/i);
      expect(h.state.writes).toHaveLength(0);
      expect(h.mockInvalidateAdminPackingList).not.toHaveBeenCalled();
    });

    it("scopes the item guard and delete to the caller org", async () => {
      const result = await deleteCategory("cat-1");

      expect(result.success).toBe(true);
      expect(boundValues(h.state.itemLookups[0])).toEqual(expect.arrayContaining(["cat-1", "org-1"]));
      expect(boundValues(h.state.writes[0]?.condition)).toEqual(expect.arrayContaining(["cat-1", "org-1"]));
      expect(boundPairs(h.state.itemLookups[0])).toEqual(expect.arrayContaining([["packingListItems.orgId", "org-1"]]));
      expect(boundPairs(h.state.writes[0]?.condition)).toEqual(
        expect.arrayContaining([["packingListCategories.orgId", "org-1"]]),
      );
      expect(h.mockInvalidateAdminPackingList).toHaveBeenCalledOnce();
    });
  });

  describe("createItem", () => {
    it("rejects a category that does not belong to the caller org", async () => {
      h.state.category = null;

      const result = await createItem(
        form({ categoryId: "other-org-cat", name: "Tent stakes", notes: null, sortOrder: "0" }),
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/category not found/i);
      expect(h.state.writes).toHaveLength(0);
      expect(boundValues(h.state.categoryLookups[0])).toEqual(expect.arrayContaining(["other-org-cat", "org-1"]));
      expect(boundPairs(h.state.categoryLookups[0])).toEqual(
        expect.arrayContaining([["packingListCategories.orgId", "org-1"]]),
      );
    });

    it("inserts after validating category ownership", async () => {
      const result = await createItem(
        form({ categoryId: "cat-1", name: "Rebar caps", notes: "required", sortOrder: "3" }),
      );

      expect(result.success).toBe(true);
      expect(h.state.writes[0]).toMatchObject({
        op: "insert",
        table: "packingListItems",
        values: {
          categoryId: "cat-1",
          name: "Rebar caps",
          notes: "required",
          sortOrder: 3,
          orgId: "org-1",
        },
      });
      expect(h.mockInvalidateAdminPackingList).toHaveBeenCalledOnce();
    });
  });

  describe("updateItem", () => {
    it("validates the target category before updating", async () => {
      h.state.category = null;

      const result = await updateItem(
        form({ id: "item-1", categoryId: "cat-foreign", name: "Hammer", notes: null, sortOrder: "1" }),
      );

      expect(result.success).toBe(false);
      expect(h.state.writes).toHaveLength(0);
      expect(boundValues(h.state.categoryLookups[0])).toEqual(expect.arrayContaining(["cat-foreign", "org-1"]));
      expect(boundPairs(h.state.categoryLookups[0])).toEqual(
        expect.arrayContaining([
          ["packingListCategories.id", "cat-foreign"],
          ["packingListCategories.orgId", "org-1"],
        ]),
      );
    });

    it("scopes the item update to the caller org", async () => {
      await updateItem(form({ id: "item-1", categoryId: "cat-1", name: "Hammer", notes: null, sortOrder: "1" }));

      expect(boundValues(h.state.writes[0]?.condition)).toEqual(expect.arrayContaining(["item-1", "org-1"]));
      expect(boundPairs(h.state.writes[0]?.condition)).toEqual(
        expect.arrayContaining([["packingListItems.orgId", "org-1"]]),
      );
      expect(h.mockInvalidateAdminPackingList).toHaveBeenCalledOnce();
    });
  });

  describe("deleteItem", () => {
    it("scopes the delete to the caller org", async () => {
      await deleteItem("item-1");

      expect(boundValues(h.state.writes[0]?.condition)).toEqual(expect.arrayContaining(["item-1", "org-1"]));
      expect(boundPairs(h.state.writes[0]?.condition)).toEqual(
        expect.arrayContaining([["packingListItems.orgId", "org-1"]]),
      );
      expect(h.mockInvalidateAdminPackingList).toHaveBeenCalledOnce();
    });
  });
});
