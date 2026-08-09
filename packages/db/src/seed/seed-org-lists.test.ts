import { describe, expect, it } from "vitest";

import type { Tx } from "../plan-limits";
import { checklistCategories, checklistItems } from "../schema/schema";
import { DEFAULT_CHECKLIST } from "./default-checklist";
import * as seedModule from "./seed-org-lists";
import { seedDefaultChecklist } from "./seed-org-lists";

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
  it("checklist has the expected shape and counts", () => {
    expect(DEFAULT_CHECKLIST).toHaveLength(3);
    expect(DEFAULT_CHECKLIST.flatMap((c) => c.items)).toHaveLength(24);
    const names = DEFAULT_CHECKLIST.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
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
  });
});

describe("seedDefaultPackingList removal", () => {
  it("no longer exists — new orgs compose against the template instead of copying it", () => {
    expect("seedDefaultPackingList" in seedModule).toBe(false);
  });

  it("still seeds the checklist, which is a different domain and unaffected", () => {
    expect(typeof seedModule.seedDefaultChecklist).toBe("function");
  });
});
