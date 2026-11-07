import type { ReactNode } from "react";

import { describe, expect, it, vi } from "vitest";

import AdminInventoryPage from "./page";

const { mockRequireAdminContext } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
}));

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeature: vi.fn() }));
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
  inventoryItems: { orgId: "orgId", category: "category", locationId: "locationId" },
  inventoryLocations: {},
  inventoryShoppingList: {},
}));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminInventory: vi.fn() } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/portal-data/contracts", () => ({ requireUUID: vi.fn() }));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));
// The page only passes this action to a client list. Its real module resolves event scope, which
// pulls in the database layer this page test does not need.
vi.mock("../shopping/actions", () => ({ convertPurchasedItemToInventory: vi.fn() }));
vi.mock("./inventory-item-form", () => ({ InventoryItemForm: () => null }));
vi.mock("./inventory-table-row", () => ({ InventoryTableRow: () => null }));

describe("AdminInventoryPage auth gate (V2)", () => {
  it("calls requireAdminContext, not requireOrgContext, before doing any work", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new Error("admin only"));
    await expect(AdminInventoryPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("admin only");

    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });
});
