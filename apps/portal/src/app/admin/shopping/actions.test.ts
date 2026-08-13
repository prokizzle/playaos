import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    supabaseUserId: "sb-admin",
    role: "admin",
    email: "admin@test.com",
  }),
}));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }),
}));

const {
  shoppingItems,
  inventoryItems,
  inventoryLocations,
  mockInsertValues,
  mockUpdateSet,
  mockUpdateWhere,
  mockDeleteWhere,
  mockShoppingFindFirst,
  mockInventoryItemFindFirst,
  mockInventoryLocationFindFirst,
  mockInventoryItemsInsertReturning,
  mockInventoryLocationsInsertReturning,
} = vi.hoisted(() => ({
  shoppingItems: { _name: "shopping_items" },
  inventoryItems: { _name: "inventory_items" },
  inventoryLocations: { _name: "inventory_locations" },
  mockInsertValues: vi.fn(),
  mockUpdateSet: vi.fn(),
  mockUpdateWhere: vi.fn(),
  mockDeleteWhere: vi.fn(),
  mockShoppingFindFirst: vi.fn(),
  mockInventoryItemFindFirst: vi.fn(),
  mockInventoryLocationFindFirst: vi.fn(),
  mockInventoryItemsInsertReturning: vi.fn(),
  mockInventoryLocationsInsertReturning: vi.fn(),
}));

vi.mock("@playa-os/db/schema", () => ({ shoppingItems, inventoryItems, inventoryLocations }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      shoppingItems: { findFirst: (...args: unknown[]) => mockShoppingFindFirst(...args) },
      inventoryItems: { findFirst: (...args: unknown[]) => mockInventoryItemFindFirst(...args) },
      inventoryLocations: { findFirst: (...args: unknown[]) => mockInventoryLocationFindFirst(...args) },
    },
    insert: (table: unknown) => ({
      values: (...args: unknown[]) => {
        mockInsertValues(table, ...args);
        if (table === inventoryItems) return { returning: mockInventoryItemsInsertReturning };
        if (table === inventoryLocations) {
          return { onConflictDoNothing: () => ({ returning: mockInventoryLocationsInsertReturning }) };
        }
        return Promise.resolve(undefined);
      },
    }),
    update: (table: unknown) => ({
      set: (...args: unknown[]) => {
        mockUpdateSet(table, ...args);
        return { where: (...whereArgs: unknown[]) => mockUpdateWhere(table, ...whereArgs) };
      },
    }),
    delete: (table: unknown) => ({
      where: (...args: unknown[]) => mockDeleteWhere(table, ...args),
    }),
  },
}));

vi.mock("@playa-os/portal-data/contracts", () => ({
  requireUUID: (value: string, name: string) => {
    if (!value) throw new Error(`${name} is required`);
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminShopping: vi.fn(), adminInventory: vi.fn() },
}));

import { invalidate } from "@playa-os/portal-infra/cache";

import {
  addShoppingItem,
  convertToInventoryItem,
  deleteShoppingItem,
  toggleShoppingItem,
  updateShoppingItem,
} from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("addShoppingItem", () => {
  it("inserts a shopping item with the given title and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("title", "50ft Extension Cord");

    const result = await addShoppingItem(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsertValues).toHaveBeenCalledWith(
      shoppingItems,
      expect.objectContaining({ title: "50ft Extension Cord", orgId: "org-1" }),
    );
    expect(invalidate.adminShopping).toHaveBeenCalled();
  });

  it("rejects an empty title", async () => {
    const formData = new FormData();
    formData.set("title", "  ");

    const result = await addShoppingItem(formData);

    expect(result.success).toBe(false);
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.adminShopping).not.toHaveBeenCalled();
  });
});

describe("updateShoppingItem", () => {
  it("updates fields by itemId and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("itemId", "item-1");
    formData.set("title", "Propane Tank");
    formData.set("quantity", "2");
    formData.set("unitCost", "45.50");
    formData.set("store", "Home Depot");

    const result = await updateShoppingItem(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      shoppingItems,
      expect.objectContaining({ title: "Propane Tank", quantity: 2, unitCost: "45.5", store: "Home Depot" }),
    );
    expect(invalidate.adminShopping).toHaveBeenCalled();
  });

  it("rejects an empty title", async () => {
    const formData = new FormData();
    formData.set("itemId", "item-1");
    formData.set("title", "");

    const result = await updateShoppingItem(formData);

    expect(result.success).toBe(false);
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });
});

describe("toggleShoppingItem", () => {
  beforeEach(() => {
    mockShoppingFindFirst.mockResolvedValue({ id: "item-1", status: "open" });
  });

  it("marks an item completed and sets completedAt", async () => {
    const formData = new FormData();
    formData.set("itemId", "item-1");
    formData.set("completed", "true");

    const result = await toggleShoppingItem(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      shoppingItems,
      expect.objectContaining({ status: "completed", completedAt: expect.any(String) }),
    );
    expect(invalidate.adminShopping).toHaveBeenCalled();
  });

  it("reopens a completed item and clears completedAt", async () => {
    mockShoppingFindFirst.mockResolvedValue({ id: "item-1", status: "completed" });
    const formData = new FormData();
    formData.set("itemId", "item-1");
    formData.set("completed", "false");

    await toggleShoppingItem(formData);

    expect(mockUpdateSet).toHaveBeenCalledWith(
      shoppingItems,
      expect.objectContaining({ status: "open", completedAt: null }),
    );
  });

  it("rejects toggling a cancelled item", async () => {
    mockShoppingFindFirst.mockResolvedValue({ id: "item-1", status: "cancelled" });
    const formData = new FormData();
    formData.set("itemId", "item-1");
    formData.set("completed", "true");

    const result = await toggleShoppingItem(formData);

    expect(result).toEqual({ success: false, error: "Cannot toggle a cancelled item" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(invalidate.adminShopping).not.toHaveBeenCalled();
  });

  it("errors when the item does not exist", async () => {
    mockShoppingFindFirst.mockResolvedValue(undefined);
    const formData = new FormData();
    formData.set("itemId", "item-missing");
    formData.set("completed", "true");

    const result = await toggleShoppingItem(formData);

    expect(result).toEqual({ success: false, error: "Shopping item not found" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });
});

describe("deleteShoppingItem", () => {
  it("deletes by itemId and invalidates cache", async () => {
    const formData = new FormData();
    formData.set("itemId", "item-1");

    const result = await deleteShoppingItem(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockDeleteWhere).toHaveBeenCalled();
    expect(invalidate.adminShopping).toHaveBeenCalled();
  });
});

describe("convertToInventoryItem", () => {
  beforeEach(() => {
    mockShoppingFindFirst.mockResolvedValue({
      id: "item-1",
      title: "Propane Tank",
      quantity: 2,
      unitCost: "45.50",
      team: "kitchen",
    });
  });

  it("creates a new inventory item with a default location when no location exists yet", async () => {
    mockInventoryLocationsInsertReturning.mockResolvedValue([{ id: "loc-unassigned" }]);
    mockInventoryItemsInsertReturning.mockResolvedValue([{ id: "inv-1" }]);

    const formData = new FormData();
    formData.set("itemId", "item-1");

    const result = await convertToInventoryItem(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsertValues).toHaveBeenCalledWith(
      inventoryLocations,
      expect.objectContaining({ orgId: "org-1", slug: "unassigned" }),
    );
    expect(mockInsertValues).toHaveBeenCalledWith(
      inventoryItems,
      expect.objectContaining({
        name: "Propane Tank",
        category: "kitchen",
        quantityOnHand: 2,
        locationId: "loc-unassigned",
        orgId: "org-1",
      }),
    );
    expect(mockUpdateSet).toHaveBeenCalledWith(shoppingItems, expect.objectContaining({ inventoryItemId: "inv-1" }));
    expect(invalidate.adminShopping).toHaveBeenCalled();
    expect(invalidate.adminInventory).toHaveBeenCalled();
  });

  it("falls back to the existing default location when the insert conflicts", async () => {
    // onConflictDoNothing returns no row when the (orgId, slug) unique constraint already exists
    mockInventoryLocationsInsertReturning.mockResolvedValue([]);
    mockInventoryLocationFindFirst.mockResolvedValue({ id: "loc-existing" });
    mockInventoryItemsInsertReturning.mockResolvedValue([{ id: "inv-2" }]);

    const formData = new FormData();
    formData.set("itemId", "item-1");

    await convertToInventoryItem(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      inventoryItems,
      expect.objectContaining({ locationId: "loc-existing" }),
    );
  });

  it("errors when the location insert conflicts and no existing location can be found", async () => {
    mockInventoryLocationsInsertReturning.mockResolvedValue([]);
    mockInventoryLocationFindFirst.mockResolvedValue(undefined);

    const formData = new FormData();
    formData.set("itemId", "item-1");

    const result = await convertToInventoryItem(formData);

    expect(result).toEqual({ success: false, error: "Failed to create or find default inventory location" });
  });

  it("links to an existing inventory item instead of creating one", async () => {
    mockInventoryItemFindFirst.mockResolvedValue({ id: "inv-existing" });

    const formData = new FormData();
    formData.set("itemId", "item-1");
    formData.set("existingInventoryItemId", "inv-existing");

    const result = await convertToInventoryItem(formData);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsertValues).not.toHaveBeenCalledWith(inventoryItems, expect.anything());
    expect(mockUpdateSet).toHaveBeenCalledWith(
      shoppingItems,
      expect.objectContaining({ inventoryItemId: "inv-existing" }),
    );
  });

  it("errors when the shopping item does not exist", async () => {
    mockShoppingFindFirst.mockResolvedValue(undefined);

    const formData = new FormData();
    formData.set("itemId", "item-missing");

    const result = await convertToInventoryItem(formData);

    expect(result).toEqual({ success: false, error: "Shopping item not found" });
  });

  it("errors when linking to an inventory item that does not exist", async () => {
    mockInventoryItemFindFirst.mockResolvedValue(undefined);

    const formData = new FormData();
    formData.set("itemId", "item-1");
    formData.set("existingInventoryItemId", "inv-missing");

    const result = await convertToInventoryItem(formData);

    expect(result).toEqual({ success: false, error: "Inventory item not found" });
  });
});
