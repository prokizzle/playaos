import type { PackingCampAdminList, PlayaOSClient } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createServiceClient } from "@/lib/supabase/server";

import { buildPackingDomain } from "./packing";

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

describe("packing domain — PlayaOS backend", () => {
  it("maps categories, camp items, and current-year usage into the page shape", async () => {
    const response: PackingCampAdminList = {
      categories: [{ id: "category-1", name: "Shelter", sortOrder: 2 }],
      items: [
        {
          id: "item-1",
          slug: "camp:item-1",
          categoryId: "category-1",
          categoryName: "Shelter",
          name: "Rebar caps",
          notes: "Bring extras",
          sortOrder: 3,
          overridesSlug: null,
          usageCount: 4,
        },
      ],
      year: 2026,
    };
    const list = vi.fn().mockResolvedValue(response);
    const domain = buildPackingDomain(
      () => ({ packing: { campItems: { list } } }) as unknown as PlayaOSClient,
      "playaos",
    );

    await expect(domain.getAdminPageData()).resolves.toEqual({
      categories: [{ id: "category-1", name: "Shelter", sort_order: 2 }],
      items: [
        {
          id: "item-1",
          category_id: "category-1",
          name: "Rebar caps",
          notes: "Bring extras",
          sort_order: 3,
          usage_count: 4,
        },
      ],
    });
    expect(list).toHaveBeenCalledWith();
  });
});

describe("packing domain — legacy backend", () => {
  it("retains categories, camp rows, and usage counts while excluding dropped priority", async () => {
    const rowsByTable: Record<string, unknown> = {
      packing_list_categories: [{ id: "category-1", name: "Shelter", sort_order: null }],
      packing_list_items: [{ id: "item-1", category_id: "category-1", name: "Rebar caps", notes: null, sort_order: 1 }],
      member_packing_items: [{ item_id: "item-1" }, { item_id: "item-1" }],
    };
    const from = vi.fn((table: string) => {
      const result = { data: rowsByTable[table], error: null };
      const query = {
        select: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        neq: vi.fn().mockReturnThis(),
        // biome-ignore lint/suspicious/noThenProperty: Supabase query builder is thenable
        then: (resolve: (value: typeof result) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(result).then(resolve, reject),
      };
      return query;
    });
    vi.mocked(createServiceClient).mockReturnValue({ from } as never);
    const domain = buildPackingDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.getAdminPageData()).resolves.toEqual({
      categories: [{ id: "category-1", name: "Shelter", sort_order: 0 }],
      items: [
        {
          id: "item-1",
          category_id: "category-1",
          name: "Rebar caps",
          notes: null,
          sort_order: 1,
          usage_count: 2,
        },
      ],
    });
    expect(from).toHaveBeenCalledWith("packing_list_items");
    expect(from).toHaveBeenCalledWith("member_packing_items");
  });
});

describe("packing writes — PlayaOS backend", () => {
  function setup(slug = "shelter/rebar-caps") {
    const campItems = {
      list: vi.fn().mockResolvedValue({
        categories: [{ id: "category-1", name: "Shelter" }],
        items: [{ id: "item-1", slug }],
      }),
      upsert: vi.fn().mockResolvedValue({}),
      remove: vi.fn().mockResolvedValue({ ok: true }),
      createCategory: vi.fn().mockResolvedValue({ ok: true }),
      updateCategory: vi.fn().mockResolvedValue({ ok: true }),
      removeCategory: vi.fn().mockResolvedValue({ ok: true }),
    };
    const domain = buildPackingDomain(() => ({ packing: { campItems } }) as unknown as PlayaOSClient, "playaos");
    return { domain, campItems };
  }

  const input = { categoryId: "category-1", name: "Rebar caps", notes: null, sortOrder: 3 };

  it("preserves an override's published slug for updates and deletes", async () => {
    const { domain, campItems } = setup();
    await domain.updateItem("item-1", input);
    expect(campItems.upsert).toHaveBeenCalledWith({
      slug: "shelter/rebar-caps",
      category: "Shelter",
      name: "Rebar caps",
      notes: null,
      sortOrder: 3,
    });
    await domain.deleteItem("item-1");
    expect(campItems.remove).toHaveBeenCalledWith("shelter/rebar-caps");
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("creates a standalone camp slug and resolves the selected category name", async () => {
    const { domain, campItems } = setup();
    await domain.createItem(input);
    expect(campItems.upsert).toHaveBeenCalledWith({
      slug: expect.stringMatching(/^camp:[0-9a-f-]{36}$/),
      category: "Shelter",
      name: "Rebar caps",
      notes: null,
      sortOrder: 3,
    });
  });

  it("does not recreate stale item IDs or invent category names", async () => {
    const { domain, campItems } = setup();
    await expect(domain.updateItem("missing", input)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(domain.createItem({ ...input, categoryId: "missing" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(domain.deleteItem("missing")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(campItems.upsert).not.toHaveBeenCalled();
    expect(campItems.remove).not.toHaveBeenCalled();
  });

  it("forwards category writes and propagates conflicts without a legacy fallback", async () => {
    const { domain, campItems } = setup();
    const category = { name: "Shelter", sortOrder: 2 };
    await domain.createCategory(category);
    await domain.updateCategory("category-1", category);
    expect(campItems.createCategory).toHaveBeenCalledWith(category);
    expect(campItems.updateCategory).toHaveBeenCalledWith("category-1", category);
    campItems.removeCategory.mockRejectedValue(new Error("Category has items"));
    await expect(domain.deleteCategory("category-1")).rejects.toThrow("Category has items");
    expect(createServiceClient).not.toHaveBeenCalled();
  });
});

describe("packing writes — legacy backend", () => {
  it("retains table names, field mapping, and ID filters without reading API credentials", async () => {
    const query = {
      insert: vi.fn().mockResolvedValue({ error: null }),
      update: vi.fn().mockReturnThis(),
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ error: null }),
    };
    const from = vi.fn().mockReturnValue(query);
    vi.mocked(createServiceClient).mockReturnValue({ from } as never);
    const getClient = vi.fn();
    const domain = buildPackingDomain(getClient, "legacy");
    await domain.createCategory({ name: "Shelter", sortOrder: 2 });
    expect(query.insert).toHaveBeenCalledWith({ name: "Shelter", sort_order: 2 });
    await domain.updateItem("item-1", { categoryId: "cat-1", name: "Caps", notes: null, sortOrder: 1 });
    expect(query.update).toHaveBeenCalledWith({ category_id: "cat-1", name: "Caps", notes: null, sort_order: 1 });
    expect(query.eq).toHaveBeenCalledWith("id", "item-1");
    await domain.deleteItem("item-1");
    expect(from).toHaveBeenCalledWith("packing_list_items");
    expect(getClient).not.toHaveBeenCalled();
  });
});
