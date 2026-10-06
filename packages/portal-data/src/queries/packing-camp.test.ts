import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Camp packing-layer writes (PLA-1204). Mirrors the org-scoping and conflict
 * guards that lived in the portal admin actions.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    category: null as { id: string; name?: string } | null,
    categoryByName: null as { id: string; name: string } | null,
    categoryItem: null as { id: string } | null,
    template: null as { slug: string; name: string } | null,
    existingItem: null as {
      id: string;
      overridesSlug: string | null;
      categoryId: string;
      name: string;
      notes: string | null;
      sortOrder: number;
    } | null,
    insertReturning: [] as { id: string }[],
    writes: [] as { op: "insert" | "update" | "delete"; table: string; values?: unknown; condition?: unknown }[],
    categoryLookups: [] as unknown[],
    itemLookups: [] as unknown[],
    selectRows: [] as unknown[],
    categorySelectRows: [] as { id: string; name: string }[],
    categoryListRows: [] as { id: string; name: string; sortOrder: number | null }[],
  };
  return { state };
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
vi.mock("@playa-os/db", () => ({
  campItemIdFromSlug: (slug: string) => (slug.startsWith("camp:") ? slug.slice(5) : null),
  countPackingStatusBySlug: vi.fn(async () => new Map([["shelter/rebar-caps", 3]])),
}));

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  asc: (col: unknown) => ({ type: "asc", left: col }),
  sql: Object.assign((strings: TemplateStringsArray, ..._values: unknown[]) => ({ type: "sql", strings }), {
    raw: (s: string) => s,
  }),
}));

vi.mock("@playa-os/db/client", () => {
  const afterWhere = (selectedTable: string) => {
    const chain: {
      for: (_mode: string) => typeof chain;
      orderBy: () => Promise<unknown[]>;
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise<unknown>;
    } = {
      for: () => chain,
      orderBy: async () => (selectedTable === "packingListCategories" ? h.state.categoryListRows : h.state.selectRows),
      // biome-ignore lint/suspicious/noThenProperty: mock thenable for await select().from().where()
      then: (resolve, reject) => Promise.resolve(h.state.categorySelectRows).then(resolve, reject),
    };
    return chain;
  };
  const afterFrom = (selectedTable: string) => {
    const chain = {
      innerJoin: () => chain,
      where: () => afterWhere(selectedTable),
    };
    return chain;
  };
  const dbAdmin = {
    query: {
      packingListCategories: {
        findFirst: vi.fn(async (args: { where: unknown }) => {
          h.state.categoryLookups.push(args.where);
          // Name-based lookups for upsert use the same mock; prefer categoryByName when set.
          return h.state.categoryByName ?? h.state.category;
        }),
      },
      packingListItems: {
        findFirst: vi.fn(async (args: { where: unknown }) => {
          h.state.itemLookups.push(args.where);
          return h.state.existingItem ?? h.state.categoryItem;
        }),
      },
      packingTemplateItems: {
        findFirst: vi.fn(async () => h.state.template),
      },
    },
    execute: vi.fn(async () => []),
    select: () => ({ from: (table: { __table?: string }) => afterFrom(table.__table ?? "") }),
    insert: (table: unknown) => ({
      values: (values: unknown) => {
        h.state.writes.push({
          op: "insert",
          table: String((table as { __table?: string }).__table ?? table),
          values,
        });
        return {
          // biome-ignore lint/suspicious/noThenProperty: mock thenable for the Drizzle insert chain
          then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
            Promise.resolve(undefined).then(resolve, reject),
          returning: async () => h.state.insertReturning,
        };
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
    transaction: async <T>(fn: (tx: typeof dbAdmin) => Promise<T>): Promise<T> => fn(dbAdmin),
  };
  return { dbAdmin };
});

import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";

import {
  createPackingCampItem,
  createPackingCategory,
  deletePackingCampItem,
  deletePackingCategory,
  listPackingCampAdmin,
  listPackingCampItems,
  updatePackingCampItem,
  upsertPackingCampItem,
} from "./packing-camp";

function boundPairs(cond: unknown): [string, unknown][] {
  if (!cond || typeof cond !== "object") return [];
  const c = cond as Condition;
  if (c.type === "eq") return [[String(c.left), c.right]];
  if (c.type === "and" && c.conditions) return c.conditions.flatMap(boundPairs);
  return [];
}

beforeEach(() => {
  h.state.category = { id: "cat-1", name: "Shelter" };
  h.state.categoryByName = null;
  h.state.categoryItem = null;
  h.state.template = null;
  h.state.existingItem = null;
  h.state.insertReturning = [{ id: "item-1" }];
  h.state.writes = [];
  h.state.categoryLookups = [];
  h.state.itemLookups = [];
  h.state.selectRows = [];
  h.state.categorySelectRows = [];
  h.state.categoryListRows = [];
});

describe("createPackingCampItem", () => {
  it("refuses a category outside the org before insert", async () => {
    h.state.category = null;
    await expect(createPackingCampItem("org-1", { categoryId: "foreign", name: "Rebar caps" })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(h.state.writes).toEqual([]);
    expect(boundPairs(h.state.categoryLookups[0])).toEqual(
      expect.arrayContaining([
        ["packingListCategories.id", "foreign"],
        ["packingListCategories.orgId", "org-1"],
      ]),
    );
  });

  it("inserts scoped to the org", async () => {
    await createPackingCampItem("org-1", { categoryId: "cat-1", name: "Rebar caps", notes: "Bring extras" });
    expect(h.state.writes).toEqual([
      {
        op: "insert",
        table: "packingListItems",
        values: expect.objectContaining({
          categoryId: "cat-1",
          name: "Rebar caps",
          notes: "Bring extras",
          orgId: "org-1",
        }),
      },
    ]);
  });
});

describe("deletePackingCategory", () => {
  it("conflicts when the category still has items", async () => {
    h.state.categoryItem = { id: "item-1" };
    await expect(deletePackingCategory("org-1", "cat-1")).rejects.toBeInstanceOf(ConflictError);
    expect(h.state.writes).toEqual([]);
  });

  it("deletes when empty, scoped to org", async () => {
    await deletePackingCategory("org-1", "cat-1");
    expect(h.state.writes[0]).toEqual(
      expect.objectContaining({
        op: "delete",
        table: "packingListCategories",
      }),
    );
    expect(boundPairs(h.state.writes[0].condition)).toEqual(
      expect.arrayContaining([
        ["packingListCategories.id", "cat-1"],
        ["packingListCategories.orgId", "org-1"],
      ]),
    );
  });
});

describe("updatePackingCampItem / deletePackingCampItem", () => {
  it("scopes update by orgId", async () => {
    await updatePackingCampItem("org-1", "item-1", { categoryId: "cat-1", name: "Updated" });
    expect(boundPairs(h.state.writes[0].condition)).toEqual(
      expect.arrayContaining([
        ["packingListItems.id", "item-1"],
        ["packingListItems.orgId", "org-1"],
      ]),
    );
  });

  it("scopes delete by orgId", async () => {
    await deletePackingCampItem("org-1", "item-1");
    expect(boundPairs(h.state.writes[0].condition)).toEqual(
      expect.arrayContaining([
        ["packingListItems.id", "item-1"],
        ["packingListItems.orgId", "org-1"],
      ]),
    );
  });
});

describe("createPackingCategory", () => {
  it("inserts with orgId", async () => {
    await createPackingCategory("org-1", { name: "Water", sortOrder: 2 });
    expect(h.state.writes[0]).toEqual({
      op: "insert",
      table: "packingListCategories",
      values: { name: "Water", sortOrder: 2, orgId: "org-1" },
    });
  });
});

describe("listPackingCampItems", () => {
  it("maps overrides_slug to the published slug", async () => {
    h.state.selectRows = [
      {
        id: "i1",
        categoryId: "c1",
        categoryName: "Shelter",
        name: "Rebar caps",
        notes: null,
        sortOrder: 0,
        overridesSlug: "shelter-setup/rebar-caps",
      },
      {
        id: "i2",
        categoryId: "c1",
        categoryName: "Shelter",
        name: "Camp tarp",
        notes: "Blue",
        sortOrder: 1,
        overridesSlug: null,
      },
    ];
    const rows = await listPackingCampItems("org-1");
    expect(rows.map((r) => r.slug)).toEqual(["shelter-setup/rebar-caps", "camp:i2"]);
  });
});

describe("listPackingCampAdmin", () => {
  it("preserves empty categories and counts status by published slug", async () => {
    h.state.categoryListRows = [{ id: "c1", name: "Shelter", sortOrder: null }];
    h.state.selectRows = [
      {
        id: "i1",
        categoryId: "c1",
        categoryName: "Shelter",
        name: "Rebar caps",
        notes: null,
        sortOrder: 0,
        overridesSlug: "shelter/rebar-caps",
      },
    ];

    await expect(listPackingCampAdmin("org-1", 2026)).resolves.toEqual({
      categories: [{ id: "c1", name: "Shelter", sortOrder: 0 }],
      items: [expect.objectContaining({ slug: "shelter/rebar-caps", usageCount: 3 })],
      year: 2026,
    });
  });
});

describe("upsertPackingCampItem", () => {
  it("inserts an override keyed by slug when none exists", async () => {
    h.state.categorySelectRows = [{ id: "cat-1", name: "Shelter" }];
    h.state.template = { slug: "shelter-setup/rebar-caps", name: "Rebar caps" };
    h.state.existingItem = null;
    h.state.categoryItem = null;

    const row = await upsertPackingCampItem("org-1", {
      slug: "shelter-setup/rebar-caps",
      name: "Rebar caps",
      category: "Shelter",
      notes: "Camp provides",
    });

    expect(row.slug).toBe("shelter-setup/rebar-caps");
    expect(h.state.writes[0]).toEqual({
      op: "insert",
      table: "packingListItems",
      values: expect.objectContaining({
        orgId: "org-1",
        overridesSlug: "shelter-setup/rebar-caps",
        name: "Rebar caps",
        categoryId: "cat-1",
      }),
    });
  });

  it("updates an existing override without changing identity", async () => {
    h.state.categorySelectRows = [{ id: "cat-1", name: "Shelter" }];
    h.state.template = { slug: "shelter-setup/rebar-caps", name: "Rebar caps" };
    h.state.existingItem = {
      id: "item-9",
      overridesSlug: "shelter-setup/rebar-caps",
      categoryId: "cat-1",
      name: "Rebar caps",
      notes: null,
      sortOrder: 0,
    };

    const row = await upsertPackingCampItem("org-1", {
      slug: "shelter-setup/rebar-caps",
      name: "Rebar caps",
      category: "Shelter",
    });

    expect(row.id).toBe("item-9");
    expect(row.slug).toBe("shelter-setup/rebar-caps");
    expect(h.state.writes[0].op).toBe("update");
  });

  it("404s when the category name is not in the org", async () => {
    h.state.template = { slug: "water/jugs", name: "Jugs" };
    h.state.categorySelectRows = [];
    await expect(
      upsertPackingCampItem("org-1", { slug: "water/jugs", name: "Jugs", category: "Missing" }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("conflicts when the category name is ambiguous", async () => {
    h.state.template = { slug: "shelter-setup/rebar-caps", name: "Rebar caps" };
    h.state.categorySelectRows = [
      { id: "cat-1", name: "Shelter" },
      { id: "cat-2", name: "Shelter" },
    ];
    await expect(
      upsertPackingCampItem("org-1", {
        slug: "shelter-setup/rebar-caps",
        name: "Rebar caps",
        category: "Shelter",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(h.state.writes).toEqual([]);
  });

  it("rejects a community-source template slug", async () => {
    // Mock findFirst returns null when we only allow curated — simulate by leaving template null
    // after a community-only hit would have been filtered server-side.
    h.state.template = null;
    h.state.categorySelectRows = [{ id: "cat-1", name: "Shelter" }];
    await expect(
      upsertPackingCampItem("org-1", {
        slug: "community/extra-socks",
        name: "Extra socks",
        category: "Shelter",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(h.state.writes).toEqual([]);
  });

  it("rejects an override name that does not match the template", async () => {
    h.state.template = { slug: "shelter-setup/rebar-caps", name: "Rebar caps" };
    h.state.categorySelectRows = [{ id: "cat-1", name: "Shelter" }];
    await expect(
      upsertPackingCampItem("org-1", {
        slug: "shelter-setup/rebar-caps",
        name: "Different",
        category: "Shelter",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(h.state.writes).toEqual([]);
  });

  it("inserts a standalone camp item with the slug uuid as row id", async () => {
    const id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    h.state.categorySelectRows = [{ id: "cat-1", name: "Shelter" }];
    h.state.existingItem = null;
    h.state.categoryItem = null;
    h.state.insertReturning = [{ id }];

    const row = await upsertPackingCampItem("org-1", {
      slug: `camp:${id}`,
      name: "Camp tarp",
      category: "Shelter",
    });

    expect(row.slug).toBe(`camp:${id}`);
    expect(row.id).toBe(id);
    expect(h.state.writes[0]).toEqual({
      op: "insert",
      table: "packingListItems",
      values: expect.objectContaining({ id, orgId: "org-1", overridesSlug: null, name: "Camp tarp" }),
    });
  });

  it("rejects camp: targeting a template-override row", async () => {
    const id = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    h.state.categorySelectRows = [{ id: "cat-1", name: "Shelter" }];
    h.state.existingItem = {
      id,
      overridesSlug: "shelter-setup/rebar-caps",
      categoryId: "cat-1",
      name: "Rebar caps",
      notes: null,
      sortOrder: 0,
    };
    await expect(
      upsertPackingCampItem("org-1", { slug: `camp:${id}`, name: "Camp tarp", category: "Shelter" }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(h.state.writes).toEqual([]);
  });

  it("rejects camp: slugs that are not a UUID", async () => {
    h.state.categorySelectRows = [{ id: "cat-1", name: "Shelter" }];
    await expect(
      upsertPackingCampItem("org-1", { slug: "camp:not-a-uuid", name: "X", category: "Shelter" }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(h.state.itemLookups).toHaveLength(0);
  });
});
