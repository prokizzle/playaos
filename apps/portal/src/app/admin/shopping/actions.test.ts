import { ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Shopping actions are thin adapters (ADR-132, playa-0i3qp.11.2.40). Each one admits the admin,
 * re-authorizes the bound scope token through resolveRenderedEventScope (never the event cookie),
 * parses the form and hands the rendered scope to a portal-data writer. The writer owns the
 * transaction, the locks, the assignee's participation check and the archived-event refusal
 * (kitchen/writers.test.ts); row-level scoping runs against Postgres in
 * archived-kitchen-shopping-write.integration.test.ts.
 */

const h = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  hasAdminRole: vi.fn(),
  resolveScope: vi.fn(),
  invalidateShopping: vi.fn(),
  invalidateInventory: vi.fn(),
  addShoppingItem: vi.fn(),
  updateShoppingItem: vi.fn(),
  toggleShoppingItem: vi.fn(),
  deleteShoppingItem: vi.fn(),
  convertShoppingItemInScope: vi.fn(),
  convertPurchasedShoppingItem: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.requireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.hasAdminRole }));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.resolveScope }));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminShopping: h.invalidateShopping, adminInventory: h.invalidateInventory },
}));
vi.mock("@playa-os/portal-data/shopping/writers", () => ({
  SHOPPING_TEAMS: ["infrastructure", "kitchen", "power", "water", "general"],
  addShoppingItem: h.addShoppingItem,
  updateShoppingItem: h.updateShoppingItem,
  toggleShoppingItem: h.toggleShoppingItem,
  deleteShoppingItem: h.deleteShoppingItem,
  convertShoppingItemInScope: h.convertShoppingItemInScope,
  convertPurchasedShoppingItem: h.convertPurchasedShoppingItem,
}));

const {
  addShoppingItem,
  convertPurchasedItemToInventory,
  convertToInventoryItem,
  deleteShoppingItem,
  toggleShoppingItem,
  updateShoppingItem,
} = await import("./actions");

const ADMIN = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Event A" }, 2026);
const TOKEN_A = "event-a";
const ANNUAL_TOKEN = "annual:2026";
const A_SCOPE = { year: 2026, eventId: "event-a" };
const ANNUAL_SCOPE = { year: 2026, eventId: null };
const ITEM = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const MEMBER = "0f8fad5b-d9cb-469f-a165-70867728950e";
const STOCK = "16fd2706-8baf-433b-82eb-8c7fada847da";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const writers = () => [
  h.addShoppingItem,
  h.updateShoppingItem,
  h.toggleShoppingItem,
  h.deleteShoppingItem,
  h.convertShoppingItemInScope,
  h.convertPurchasedShoppingItem,
];

beforeEach(() => {
  for (const mock of Object.values(h)) mock.mockReset();
  h.requireAdminContext.mockResolvedValue(ADMIN);
  h.hasAdminRole.mockResolvedValue(true);
  h.resolveScope.mockImplementation(async (_actor: unknown, token: unknown) => {
    if (token === TOKEN_A) return EVENT_A;
    if (token === ANNUAL_TOKEN) return { kind: "annual", year: 2026 };
    throw new ForbiddenError("Event is not available");
  });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("scope resolution", () => {
  it("re-authorizes the bound token as manage, after the admin gate", async () => {
    await addShoppingItem(TOKEN_A, form({ title: "Rope" }));

    expect(h.resolveScope).toHaveBeenCalledWith(ADMIN, TOKEN_A, "manage");
    expect(h.requireAdminContext.mock.invocationCallOrder[0]).toBeLessThan(h.resolveScope.mock.invocationCallOrder[0]);
  });

  it("scopes a delegate admitted by requireAdminContext as an organizer", async () => {
    h.requireAdminContext.mockResolvedValue({ ...ADMIN, role: "member" });
    await addShoppingItem(TOKEN_A, form({ title: "Rope" }));
    expect(h.resolveScope).toHaveBeenCalledWith({ ...ADMIN, role: "admin" }, TOKEN_A, "manage");
  });

  it("writes nothing when the admin gate rejects", async () => {
    h.requireAdminContext.mockRejectedValue(new ForbiddenError("Forbidden"));
    expect(await addShoppingItem(TOKEN_A, form({ title: "Rope" }))).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
    expect(h.resolveScope).not.toHaveBeenCalled();
    for (const writer of writers()) expect(writer).not.toHaveBeenCalled();
  });

  it("writes nothing when the rendered scope is no longer valid", async () => {
    expect(await addShoppingItem("event-gone", form({ title: "Rope" }))).toMatchObject({ success: false });
    for (const writer of writers()) expect(writer).not.toHaveBeenCalled();
  });

  it.each([
    ["updateShoppingItem", () => updateShoppingItem(TOKEN_A, form({ itemId: "item-1", title: "Rope" }))],
    ["toggleShoppingItem", () => toggleShoppingItem(TOKEN_A, form({ itemId: "item-1", completed: "true" }))],
    ["deleteShoppingItem", () => deleteShoppingItem(TOKEN_A, form({ itemId: "item-1" }))],
    ["convertToInventoryItem", () => convertToInventoryItem(TOKEN_A, form({ itemId: "item-1" }))],
    ["convertPurchasedItemToInventory", () => convertPurchasedItemToInventory(form({ itemId: "item-1" }))],
  ])("%s rejects a malformed id before any write", async (_name, call) => {
    expect(await call()).toMatchObject({ success: false, code: "VALIDATION" });
    for (const writer of writers()) expect(writer).not.toHaveBeenCalled();
  });
});

describe("addShoppingItem", () => {
  it("adds an item from an A-rendered form under event A and A's year", async () => {
    expect(await addShoppingItem(TOKEN_A, form({ title: "  Rope  " }))).toEqual({ success: true, data: undefined });
    expect(h.addShoppingItem).toHaveBeenCalledWith("org-1", A_SCOPE, "Rope");
    expect(h.invalidateShopping).toHaveBeenCalled();
  });

  it("stamps the configured year, not the clock's, with no event on the annual path", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-01T00:00:00Z"));
    await addShoppingItem(ANNUAL_TOKEN, form({ title: "Rope" }));
    expect(h.addShoppingItem).toHaveBeenCalledWith("org-1", ANNUAL_SCOPE, "Rope");
  });

  it("rejects an empty title", async () => {
    expect(await addShoppingItem(TOKEN_A, form({ title: "   " }))).toMatchObject({ success: false });
    expect(h.addShoppingItem).not.toHaveBeenCalled();
  });
});

describe("updateShoppingItem", () => {
  it("hands the parsed fields and the rendered scope to the writer, and invalidates", async () => {
    const result = await updateShoppingItem(
      TOKEN_A,
      form({
        itemId: ITEM,
        title: "Rope",
        quantity: "3",
        unitCost: "4.50",
        store: "Home Depot",
        notes: "",
        assigneeId: MEMBER,
        team: "power",
        dueDate: "2026-08-01",
      }),
    );

    expect(result).toEqual({ success: true, data: undefined });
    expect(h.updateShoppingItem).toHaveBeenCalledWith("org-1", A_SCOPE, ITEM, {
      title: "Rope",
      quantity: 3,
      unitCost: "4.5",
      store: "Home Depot",
      notes: null,
      assigneeId: MEMBER,
      team: "power",
      dueDate: "2026-08-01",
    });
    expect(h.invalidateShopping).toHaveBeenCalled();
  });

  it("limits an annual update to the annual scope", async () => {
    await updateShoppingItem(ANNUAL_TOKEN, form({ itemId: ITEM, title: "Rope" }));
    expect(h.updateShoppingItem.mock.calls[0]?.[1]).toEqual(ANNUAL_SCOPE);
  });

  it("normalizes blank and invalid numbers to null", async () => {
    await updateShoppingItem(TOKEN_A, form({ itemId: ITEM, title: "Rope", quantity: "many", unitCost: "-2" }));
    expect(h.updateShoppingItem.mock.calls[0]?.[3]).toMatchObject({ quantity: null, unitCost: null, team: null });
  });

  it("rejects an unknown team and a malformed assignee before any write", async () => {
    expect(await updateShoppingItem(TOKEN_A, form({ itemId: ITEM, title: "Rope", team: "pirates" }))).toMatchObject({
      success: false,
      code: "VALIDATION",
    });
    expect(
      await updateShoppingItem(TOKEN_A, form({ itemId: ITEM, title: "Rope", assigneeId: "not-a-uuid" })),
    ).toMatchObject({ success: false, code: "VALIDATION" });
    expect(h.updateShoppingItem).not.toHaveBeenCalled();
  });

  it("surfaces the writer's refusal of an assignee outside the event", async () => {
    h.updateShoppingItem.mockRejectedValue(new ValidationError("The assignee does not take part in this event"));
    const result = await updateShoppingItem(TOKEN_A, form({ itemId: ITEM, title: "Rope", assigneeId: MEMBER }));
    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(h.invalidateShopping).not.toHaveBeenCalled();
  });

  it("is not found when the item belongs to another event", async () => {
    h.updateShoppingItem.mockRejectedValue(new NotFoundError("Shopping item", ITEM));
    expect(await updateShoppingItem(TOKEN_A, form({ itemId: ITEM, title: "Rope" }))).toMatchObject({
      success: false,
      code: "NOT_FOUND",
    });
  });

  it("rejects an empty title", async () => {
    expect(await updateShoppingItem(TOKEN_A, form({ itemId: ITEM, title: "" }))).toMatchObject({ success: false });
    expect(h.updateShoppingItem).not.toHaveBeenCalled();
  });
});

describe("toggleShoppingItem", () => {
  it.each([
    ["true", true],
    ["false", false],
  ])("passes completed=%s through the rendered scope", async (raw, completed) => {
    await toggleShoppingItem(TOKEN_A, form({ itemId: ITEM, completed: raw }));
    expect(h.toggleShoppingItem).toHaveBeenCalledWith("org-1", A_SCOPE, ITEM, completed);
  });

  it("surfaces the writer's refusal to toggle a cancelled item", async () => {
    h.toggleShoppingItem.mockRejectedValue(new ValidationError("Cannot toggle a cancelled item"));
    expect(await toggleShoppingItem(TOKEN_A, form({ itemId: ITEM, completed: "true" }))).toMatchObject({
      success: false,
      code: "VALIDATION",
    });
  });
});

describe("deleteShoppingItem", () => {
  it("deletes through the rendered scope and invalidates", async () => {
    expect(await deleteShoppingItem(TOKEN_A, form({ itemId: ITEM }))).toEqual({ success: true, data: undefined });
    expect(h.deleteShoppingItem).toHaveBeenCalledWith("org-1", A_SCOPE, ITEM);
    expect(h.invalidateShopping).toHaveBeenCalled();
  });

  it("is not found for a B item deleted from an A-rendered form", async () => {
    h.deleteShoppingItem.mockRejectedValue(new NotFoundError("Shopping item", ITEM));
    expect(await deleteShoppingItem(TOKEN_A, form({ itemId: ITEM }))).toMatchObject({
      success: false,
      code: "NOT_FOUND",
    });
  });
});

describe("convertToInventoryItem", () => {
  it("converts within the rendered scope and invalidates shopping and inventory", async () => {
    expect(await convertToInventoryItem(TOKEN_A, form({ itemId: ITEM }))).toEqual({ success: true, data: undefined });
    expect(h.convertShoppingItemInScope).toHaveBeenCalledWith("org-1", A_SCOPE, ITEM, null);
    expect(h.invalidateShopping).toHaveBeenCalled();
    expect(h.invalidateInventory).toHaveBeenCalled();
  });

  it("links to an existing inventory item", async () => {
    await convertToInventoryItem(TOKEN_A, form({ itemId: ITEM, existingInventoryItemId: STOCK }));
    expect(h.convertShoppingItemInScope).toHaveBeenCalledWith("org-1", A_SCOPE, ITEM, STOCK);
  });

  it("rejects a malformed existing inventory id before any write", async () => {
    expect(
      await convertToInventoryItem(TOKEN_A, form({ itemId: ITEM, existingInventoryItemId: "stock-1" })),
    ).toMatchObject({ success: false, code: "VALIDATION" });
    expect(h.convertShoppingItemInScope).not.toHaveBeenCalled();
  });

  it("surfaces the writer's archived-event refusal", async () => {
    h.convertShoppingItemInScope.mockRejectedValue(new ForbiddenError("This event is archived and read-only"));
    expect(await convertToInventoryItem(TOKEN_A, form({ itemId: ITEM }))).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
    expect(h.invalidateInventory).not.toHaveBeenCalled();
  });
});

describe("convertPurchasedItemToInventory", () => {
  it("converts from the org-wide inventory page within the org only, with no rendered scope", async () => {
    expect(await convertPurchasedItemToInventory(form({ itemId: ITEM }))).toEqual({ success: true, data: undefined });
    expect(h.convertPurchasedShoppingItem).toHaveBeenCalledWith("org-1", ITEM, null);
    expect(h.resolveScope).not.toHaveBeenCalled();
    expect(h.invalidateInventory).toHaveBeenCalled();
  });

  it("refuses a delegate without the operations role, before any write", async () => {
    h.hasAdminRole.mockResolvedValue(false);
    expect(await convertPurchasedItemToInventory(form({ itemId: ITEM }))).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
    expect(h.hasAdminRole).toHaveBeenCalledWith("operations");
    expect(h.convertPurchasedShoppingItem).not.toHaveBeenCalled();
  });

  it("is not found for an open, cancelled or already converted item", async () => {
    h.convertPurchasedShoppingItem.mockRejectedValue(new NotFoundError("Shopping item", ITEM));
    expect(await convertPurchasedItemToInventory(form({ itemId: ITEM }))).toMatchObject({
      success: false,
      code: "NOT_FOUND",
    });
  });
});
