import { describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/db/client", () => ({
  db: new Proxy(
    {},
    {
      get() {
        throw new Error("db should not be touched in gate-only tests");
      },
    },
  ),
}));

vi.mock("@playa-os/db/schema", () => ({
  inventoryItems: { orgId: "orgId", category: "category", locationId: "locationId" },
  inventoryLocations: {},
  inventoryShoppingList: {},
}));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminInventory: vi.fn() } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/portal-data/contracts", () => ({ requireUUID: vi.fn() }));
vi.mock("@playa-os/portal-ui/ui/section-card", () => ({ SectionCard: () => null }));
vi.mock("./inventory-item-form", () => ({ InventoryItemForm: () => null }));
vi.mock("./inventory-table-row", () => ({ InventoryTableRow: () => null }));

describe("AdminInventoryPage auth gate (V2)", () => {
  it("calls requireAdminContext, not requireOrgContext, before doing any work", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new Error("admin only"));
    const { default: AdminInventoryPage } = await import("./page");

    await expect(AdminInventoryPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("admin only");

    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });
});
