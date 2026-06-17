import { describe, expect, it } from "vitest";

import type { Tx } from "../plan-limits";
import { checklistCategories, checklistItems, packingListCategories, packingListItems } from "../schema/schema";
import { DEFAULT_CHECKLIST } from "./default-checklist";
import { DEFAULT_PACKING_LIST } from "./default-packing-list";
import { seedDefaultChecklist, seedDefaultPackingList } from "./seed-org-lists";

type Row = Record<string, unknown>;

/**
 * Minimal fake of the Drizzle insert chain used by the seed helpers:
 * categories use `.insert(t).values(rows).returning(...)`, items use
 * `.insert(t).values(rows)` (awaited). `values()` returns a thenable that also
 * exposes `.returning()` so both call shapes work.
 */
function makeFakeTx(categoriesTable: unknown, existingCategories: Row[] = []) {
  const captured = { categories: [] as Row[], items: [] as Row[] };
  const tx = {
    select() {
      return {
        from() {
          return {
            where() {
              return { limit: () => Promise.resolve(existingCategories) };
            },
          };
        },
      };
    },
    insert(table: unknown) {
      return {
        values(rows: Row[]) {
          if (table === categoriesTable) captured.categories = rows;
          else captured.items = rows;
          const thenable = Promise.resolve();
          return Object.assign(thenable, {
            returning: () => Promise.resolve(rows.map((row) => ({ id: `id:${String(row.name)}`, name: row.name }))),
          });
        },
      };
    },
  };
  return { tx: tx as unknown as Tx, captured };
}

describe("default list data", () => {
  it("packing list has the expected shape and counts", () => {
    expect(DEFAULT_PACKING_LIST).toHaveLength(14);
    expect(DEFAULT_PACKING_LIST.flatMap((c) => c.items)).toHaveLength(285);
    const names = DEFAULT_PACKING_LIST.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length); // unique category names
    for (const category of DEFAULT_PACKING_LIST) {
      expect(category.name.trim()).not.toBe("");
      for (const item of category.items) expect(item.name.trim()).not.toBe("");
    }
  });

  it("checklist has the expected shape and counts", () => {
    expect(DEFAULT_CHECKLIST).toHaveLength(3);
    expect(DEFAULT_CHECKLIST.flatMap((c) => c.items)).toHaveLength(24);
    const names = DEFAULT_CHECKLIST.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("seedDefaultPackingList", () => {
  it("inserts every category and item scoped to the org with mapped category ids", async () => {
    const { tx, captured } = makeFakeTx(packingListCategories);
    await seedDefaultPackingList("org-1", tx);

    expect(captured.categories).toHaveLength(14);
    expect(captured.categories.every((c) => c.orgId === "org-1")).toBe(true);
    expect(captured.items).toHaveLength(285);
    expect(captured.items.every((i) => i.orgId === "org-1")).toBe(true);
    // categoryId is the fake id derived from the category name → mapping is wired
    const firstCategory = DEFAULT_PACKING_LIST[0];
    expect(captured.items[0].categoryId).toBe(`id:${firstCategory.name}`);
    expect(captured.items[0].sortOrder).toBe(0);
  });

  it("is idempotent — skips inserting when the org already has categories", async () => {
    const { tx, captured } = makeFakeTx(packingListCategories, [{ id: "existing" }]);
    await seedDefaultPackingList("org-1", tx);
    expect(captured.categories).toHaveLength(0);
    expect(captured.items).toHaveLength(0);
  });
});

describe("seedDefaultChecklist", () => {
  it("inserts checklist categories and items scoped to the org", async () => {
    const { tx, captured } = makeFakeTx(checklistCategories);
    await seedDefaultChecklist("org-2", tx);

    expect(captured.categories).toHaveLength(3);
    expect(captured.items).toHaveLength(24);
    expect(captured.items.every((i) => i.orgId === "org-2")).toBe(true);
    expect(checklistItems).toBeDefined();
    expect(packingListItems).toBeDefined();
  });
});
