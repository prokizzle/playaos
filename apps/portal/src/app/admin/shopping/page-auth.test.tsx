import { describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetScope } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mockRequireAdminContext,
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mockGetScope, eventScopeToken: vi.fn() }));
vi.mock("@/lib/active-event-participants", () => ({ listActiveEventParticipantIds: vi.fn() }));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: () => null }));
vi.mock("./shopping-scope", () => ({ shoppingScopeCondition: vi.fn() }));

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
  it("calls requireAdminContext before resolving the scope or touching the database", async () => {
    mockRequireAdminContext.mockReset();
    mockRequireAdminContext.mockRejectedValue(new Error("admin only"));
    const { default: AdminShoppingPage } = await import("./page");

    await expect(AdminShoppingPage()).rejects.toThrow("admin only");
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockGetScope).not.toHaveBeenCalled();
  });
});
