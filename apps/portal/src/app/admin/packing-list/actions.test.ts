import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Portal admin packing actions are thin FormData adapters over portal-data
 * (PLA-1204). Domain org-scoping and conflict guards live in packing-camp.test.ts.
 */

const {
  mockRequireAdminContext,
  mockInvalidate,
  createPackingCategory,
  updatePackingCategory,
  deletePackingCategory,
  createPackingCampItem,
  updatePackingCampItem,
  deletePackingCampItem,
} = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockInvalidate: vi.fn(),
  createPackingCategory: vi.fn(),
  updatePackingCategory: vi.fn(),
  deletePackingCategory: vi.fn(),
  createPackingCampItem: vi.fn(),
  updatePackingCampItem: vi.fn(),
  deletePackingCampItem: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminPackingList: mockInvalidate },
}));

vi.mock("@playa-os/portal-data/queries/packing-camp", () => ({
  createPackingCategory,
  updatePackingCategory,
  deletePackingCategory,
  createPackingCampItem,
  updatePackingCampItem,
  deletePackingCampItem,
}));

import { createCategory, createItem, deleteCategory, deleteItem, updateCategory, updateItem } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
  createPackingCampItem.mockResolvedValue({ id: "item-1" });
});

function form(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
}

describe("admin packing actions (PLA-1204)", () => {
  it("createCategory forwards to portal-data and invalidates", async () => {
    const result = await createCategory(form({ name: "Water", sortOrder: "3" }));
    expect(result.success).toBe(true);
    expect(createPackingCategory).toHaveBeenCalledWith("org-1", { name: "Water", sortOrder: 3 });
    expect(mockInvalidate).toHaveBeenCalled();
  });

  it("updateCategory forwards id + fields", async () => {
    await updateCategory(form({ id: "cat-1", name: "Shelter", sortOrder: "0" }));
    expect(updatePackingCategory).toHaveBeenCalledWith("org-1", "cat-1", { name: "Shelter", sortOrder: 0 });
  });

  it("deleteCategory forwards the category id", async () => {
    await deleteCategory("cat-1");
    expect(deletePackingCategory).toHaveBeenCalledWith("org-1", "cat-1");
  });

  it("createItem forwards category + fields", async () => {
    await createItem(form({ categoryId: "cat-1", name: "Rebar", notes: "x", sortOrder: "1" }));
    expect(createPackingCampItem).toHaveBeenCalledWith("org-1", {
      categoryId: "cat-1",
      name: "Rebar",
      notes: "x",
      sortOrder: 1,
    });
  });

  it("updateItem forwards id + fields", async () => {
    await updateItem(form({ id: "item-1", categoryId: "cat-1", name: "Rebar", sortOrder: "2" }));
    expect(updatePackingCampItem).toHaveBeenCalledWith("org-1", "item-1", {
      categoryId: "cat-1",
      name: "Rebar",
      notes: null,
      sortOrder: 2,
    });
  });

  it("deleteItem forwards the item id", async () => {
    await deleteItem("item-1");
    expect(deletePackingCampItem).toHaveBeenCalledWith("org-1", "item-1");
  });
});
