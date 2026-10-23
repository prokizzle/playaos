import { beforeEach, describe, expect, it, vi } from "vitest";

import { invalidate } from "@/lib/cache";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

import { createCategory, createItem, deleteCategory, deleteItem, updateCategory, updateItem } from "./actions";

vi.mock("@/lib/cache", () => ({ invalidate: { adminPackingList: vi.fn() } }));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosAdmin: vi.fn() }));
vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: async (operation: () => Promise<unknown>) => {
    try {
      return { success: true, data: await operation() };
    } catch (error) {
      return { success: false, error };
    }
  },
}));

const packing = {
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
  createItem: vi.fn(),
  updateItem: vi.fn(),
  deleteItem: vi.fn(),
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requirePlayaosAdmin).mockResolvedValue({ packing } as unknown as Awaited<
    ReturnType<typeof requirePlayaosAdmin>
  >);
});

describe("admin packing actions", () => {
  it("keeps form signatures and delegates every write through the authorized facade", async () => {
    const form = new FormData();
    form.set("id", "item-1");
    form.set("categoryId", "category-1");
    form.set("name", "Caps");
    form.set("sortOrder", "3");
    await createCategory(form);
    await updateCategory(form);
    await deleteCategory("category-1");
    await createItem(form);
    await updateItem(form);
    await deleteItem("item-1");
    expect(packing.createCategory).toHaveBeenCalledWith({ name: "Caps", sortOrder: 3 });
    expect(packing.updateCategory).toHaveBeenCalledWith("item-1", { name: "Caps", sortOrder: 3 });
    expect(packing.deleteCategory).toHaveBeenCalledWith("category-1");
    const item = { categoryId: "category-1", name: "Caps", notes: null, sortOrder: 3 };
    expect(packing.createItem).toHaveBeenCalledWith(item);
    expect(packing.updateItem).toHaveBeenCalledWith("item-1", item);
    expect(packing.deleteItem).toHaveBeenCalledWith("item-1");
    expect(requirePlayaosAdmin).toHaveBeenCalledTimes(6);
    expect(invalidate.adminPackingList).toHaveBeenCalledTimes(6);
  });

  it("does not mutate or invalidate when authentication fails", async () => {
    vi.mocked(requirePlayaosAdmin).mockRejectedValue(new Error("Not authenticated"));
    await expect(deleteItem("item-1")).resolves.toMatchObject({ success: false });
    expect(packing.deleteItem).not.toHaveBeenCalled();
    expect(invalidate.adminPackingList).not.toHaveBeenCalled();
  });

  it("keeps failures inside Result and invalidates only successful writes", async () => {
    packing.deleteCategory.mockRejectedValue(new Error("Category has items"));
    await expect(deleteCategory("category-1")).resolves.toMatchObject({ success: false });
    expect(invalidate.adminPackingList).not.toHaveBeenCalled();
  });
});
