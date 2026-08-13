import { describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: new Proxy(
    {},
    {
      get() {
        throw new Error("db should not be touched in gate-only tests");
      },
    },
  ),
}));

vi.mock("@playa-os/db/schema", () => ({
  shoppingItems: {},
  profiles: { role: "role", orgId: "orgId", id: "id", name: "name" },
  inventoryItems: { orgId: "orgId", name: "name", id: "id" },
}));

vi.mock("@playaos/ui-kit", () => ({ Card: () => null }));

vi.mock("./actions", () => ({
  addShoppingItem: vi.fn(),
  updateShoppingItem: vi.fn(),
  toggleShoppingItem: vi.fn(),
  deleteShoppingItem: vi.fn(),
  convertToInventoryItem: vi.fn(),
}));

vi.mock("./shopping-list", () => ({ ShoppingList: () => null }));

describe("AdminShoppingPage auth gate", () => {
  it("calls requireAdminContext before touching the database", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new Error("admin only"));
    const { default: AdminShoppingPage } = await import("./page");

    await expect(AdminShoppingPage()).rejects.toThrow("admin only");
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });
});
