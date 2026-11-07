import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Shopping actions write into the scope the page rendered (ADR-132). The bound token is
 * re-authorized by resolveRenderedEventScope, never the event cookie. An event scope stamps that
 * event and its year; the annual scope stamps the year and no event. Every by-id read and write is
 * limited to the org and the rendered scope, so a B item cannot be edited from an A-rendered form.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockResolveScope: vi.fn(),
  mockActiveParticipants: vi.fn(),
  mockInsertValues: vi.fn(),
  mockUpdateSet: vi.fn(),
  mockUpdateWhere: vi.fn(),
  mockDeleteWhere: vi.fn(),
  mockReturning: vi.fn(),
  mockShoppingFindFirst: vi.fn(),
  mockInventoryItemFindFirst: vi.fn(),
  mockInventoryLocationFindFirst: vi.fn(),
  mockInventoryItemsInsertReturning: vi.fn(),
  mockInventoryLocationsInsertReturning: vi.fn(),
  mockInvalidateShopping: vi.fn(),
  mockInvalidateInventory: vi.fn(),
}));

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            {
              // Symbols (Symbol.iterator, inspect, …) stay undefined so vitest's equality treats a table
              // as a plain object instead of calling a column-name string.
              get: (_t, col: string | symbol) => {
                if (typeof col === "symbol") return undefined;
                return col === "__table" ? prop : `${prop}.${col}`;
              },
            },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  isNull: (left: unknown): Condition => ({ type: "isNull", left }),
}));

/** A where() result that can be awaited directly or finished with returning(). */
function whereResult() {
  return Object.assign(Promise.resolve(undefined), { returning: (...args: unknown[]) => h.mockReturning(...args) });
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      shoppingItems: { findFirst: (...args: unknown[]) => h.mockShoppingFindFirst(...args) },
      inventoryItems: { findFirst: (...args: unknown[]) => h.mockInventoryItemFindFirst(...args) },
      inventoryLocations: { findFirst: (...args: unknown[]) => h.mockInventoryLocationFindFirst(...args) },
    },
    insert: (table: unknown) => ({
      values: (...args: unknown[]) => {
        h.mockInsertValues(table, ...args);
        if (table === schema.inventoryItems) return { returning: h.mockInventoryItemsInsertReturning };
        if (table === schema.inventoryLocations) {
          return { onConflictDoNothing: () => ({ returning: h.mockInventoryLocationsInsertReturning }) };
        }
        return Promise.resolve(undefined);
      },
    }),
    update: (table: unknown) => ({
      set: (...args: unknown[]) => {
        h.mockUpdateSet(table, ...args);
        return {
          where: (...whereArgs: unknown[]) => {
            h.mockUpdateWhere(table, ...whereArgs);
            return whereResult();
          },
        };
      },
    }),
    delete: (table: unknown) => ({
      where: (...args: unknown[]) => {
        h.mockDeleteWhere(table, ...args);
        return whereResult();
      },
    }),
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: h.mockRequireAdminContext,
  requireAdminContext: h.mockRequireAdminContext,
}));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.mockHasAdminRole }));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.mockResolveScope }));
vi.mock("@/lib/active-event-participants", () => ({ listActiveEventParticipantIds: h.mockActiveParticipants }));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
}));

vi.mock("@playa-os/portal-data/contracts", () => ({
  requireUUID: (value: string, name: string) => {
    if (!value) throw new Error(`${name} is required`);
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminShopping: h.mockInvalidateShopping, adminInventory: h.mockInvalidateInventory },
}));

import {
  addShoppingItem,
  convertPurchasedItemToInventory,
  convertToInventoryItem,
  deleteShoppingItem,
  toggleShoppingItem,
  updateShoppingItem,
} from "./actions";

const ADMIN = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Event A" });
const TOKEN_A = "event-a";
const ANNUAL_TOKEN = "annual:2026";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

/** Flatten a condition tree into its leaves, so scoping can be asserted. */
function leaves(condition: unknown, out: Condition[] = []): Condition[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) leaves(sub, out);
  else out.push(c);
  return out;
}

function hasEq(condition: unknown, left: string, right: unknown): boolean {
  return leaves(condition).some((c) => c.type === "eq" && c.left === left && c.right === right);
}

function hasIsNull(condition: unknown, left: string): boolean {
  return leaves(condition).some((c) => c.type === "isNull" && c.left === left);
}

/** The where condition of the last update on shopping_items. */
function lastShoppingUpdateWhere(): unknown {
  const calls = h.mockUpdateWhere.mock.calls.filter(([table]) => table === schema.shoppingItems);
  return calls.at(-1)?.[1];
}

describe("shopping actions", () => {
  beforeEach(() => {
    for (const mock of Object.values(h)) mock.mockReset();
    h.mockRequireAdminContext.mockResolvedValue(ADMIN);
    h.mockHasAdminRole.mockResolvedValue(true);
    h.mockResolveScope.mockResolvedValue(EVENT_A);
    h.mockActiveParticipants.mockResolvedValue(new Set(["admin-1"]));
    h.mockReturning.mockResolvedValue([{ id: "item-1" }]);
    h.mockShoppingFindFirst.mockResolvedValue({ id: "item-1", status: "open" });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  describe("scope resolution", () => {
    it("re-authorizes the bound token as manage, after the admin gate", async () => {
      await addShoppingItem(TOKEN_A, form({ title: "Rope" }));

      expect(h.mockResolveScope).toHaveBeenCalledWith(ADMIN, TOKEN_A, "manage");
      expect(h.mockRequireAdminContext.mock.invocationCallOrder[0]).toBeLessThan(
        h.mockResolveScope.mock.invocationCallOrder[0],
      );
    });

    it("scopes a delegate admitted by requireAdminContext as an organizer", async () => {
      h.mockRequireAdminContext.mockResolvedValue({ ...ADMIN, role: "member" });

      await addShoppingItem(TOKEN_A, form({ title: "Rope" }));

      expect(h.mockResolveScope).toHaveBeenCalledWith({ ...ADMIN, role: "admin" }, TOKEN_A, "manage");
    });

    it("writes nothing when the admin gate rejects", async () => {
      h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

      const result = await addShoppingItem(TOKEN_A, form({ title: "Rope" }));

      expect(result).toEqual({ success: false, error: "Forbidden" });
      expect(h.mockResolveScope).not.toHaveBeenCalled();
      expect(h.mockInsertValues).not.toHaveBeenCalled();
    });

    it("writes nothing when the rendered scope is no longer valid", async () => {
      h.mockResolveScope.mockRejectedValue(new Error("Event is not available"));

      const result = await addShoppingItem(TOKEN_A, form({ title: "Rope" }));

      expect(result).toEqual({ success: false, error: "Event is not available" });
      expect(h.mockInsertValues).not.toHaveBeenCalled();
    });
  });

  describe("addShoppingItem", () => {
    it("persists an item saved from an A-rendered form with event_id A and A's year", async () => {
      const result = await addShoppingItem(TOKEN_A, form({ title: "50ft Extension Cord" }));

      expect(result).toEqual({ success: true, data: undefined });
      expect(h.mockInsertValues).toHaveBeenCalledWith(schema.shoppingItems, {
        title: "50ft Extension Cord",
        orgId: "org-1",
        eventId: "event-a",
        year: 2026,
      });
      expect(h.mockInvalidateShopping).toHaveBeenCalled();
    });

    it("stamps the configured active year, not the clock's, with no event on the annual path", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
      h.mockResolveScope.mockResolvedValue({ kind: "annual", year: 2026 });

      await addShoppingItem(ANNUAL_TOKEN, form({ title: "Tarp" }));

      expect(h.mockInsertValues).toHaveBeenCalledWith(schema.shoppingItems, {
        title: "Tarp",
        orgId: "org-1",
        eventId: null,
        year: 2026,
      });
    });

    it("rejects an empty title", async () => {
      const result = await addShoppingItem(TOKEN_A, form({ title: "  " }));

      expect(result.success).toBe(false);
      expect(h.mockInsertValues).not.toHaveBeenCalled();
      expect(h.mockInvalidateShopping).not.toHaveBeenCalled();
    });
  });

  describe("updateShoppingItem", () => {
    it("updates fields within the org and event A, and invalidates", async () => {
      const result = await updateShoppingItem(
        TOKEN_A,
        form({ itemId: "item-1", title: "Propane Tank", quantity: "2", unitCost: "45.50", store: "Home Depot" }),
      );

      expect(result).toEqual({ success: true, data: undefined });
      expect(h.mockUpdateSet).toHaveBeenCalledWith(
        schema.shoppingItems,
        expect.objectContaining({ title: "Propane Tank", quantity: 2, unitCost: "45.5", store: "Home Depot" }),
      );
      const where = lastShoppingUpdateWhere();
      expect(hasEq(where, "shoppingItems.id", "item-1")).toBe(true);
      expect(hasEq(where, "shoppingItems.orgId", "org-1")).toBe(true);
      expect(hasEq(where, "shoppingItems.eventId", "event-a")).toBe(true);
      expect(h.mockInvalidateShopping).toHaveBeenCalled();
    });

    it("limits an annual update to the year's event-less rows", async () => {
      h.mockResolveScope.mockResolvedValue({ kind: "annual", year: 2026 });

      await updateShoppingItem(ANNUAL_TOKEN, form({ itemId: "item-1", title: "Tarp" }));

      const where = lastShoppingUpdateWhere();
      expect(hasIsNull(where, "shoppingItems.eventId")).toBe(true);
      expect(hasEq(where, "shoppingItems.year", 2026)).toBe(true);
      expect(hasEq(where, "shoppingItems.orgId", "org-1")).toBe(true);
    });

    it("is not found when the item belongs to another event", async () => {
      h.mockReturning.mockResolvedValue([]);

      const result = await updateShoppingItem(TOKEN_A, form({ itemId: "item-b", title: "Rope" }));

      expect(result).toEqual({ success: false, error: "Shopping item not found" });
      expect(h.mockInvalidateShopping).not.toHaveBeenCalled();
    });

    it("accepts an assignee who takes part in event A", async () => {
      const result = await updateShoppingItem(
        TOKEN_A,
        form({ itemId: "item-1", title: "Rope", assigneeId: "admin-1" }),
      );

      expect(result.success).toBe(true);
      expect(h.mockActiveParticipants).toHaveBeenCalledWith("org-1", "event-a", ["admin-1"]);
      expect(h.mockUpdateSet).toHaveBeenCalledWith(
        schema.shoppingItems,
        expect.objectContaining({ assigneeId: "admin-1" }),
      );
    });

    it("rejects an assignee who does not take part in event A, before any write", async () => {
      h.mockActiveParticipants.mockResolvedValue(new Set());

      const result = await updateShoppingItem(
        TOKEN_A,
        form({ itemId: "item-1", title: "Rope", assigneeId: "admin-2" }),
      );

      expect(result).toEqual({ success: false, error: "The assignee does not take part in this event" });
      expect(h.mockUpdateSet).not.toHaveBeenCalled();
    });

    it("does not check event participation for an annual assignee", async () => {
      h.mockResolveScope.mockResolvedValue({ kind: "annual", year: 2026 });

      const result = await updateShoppingItem(
        ANNUAL_TOKEN,
        form({ itemId: "item-1", title: "Rope", assigneeId: "admin-2" }),
      );

      expect(result.success).toBe(true);
      expect(h.mockActiveParticipants).not.toHaveBeenCalled();
    });

    it("rejects an empty title", async () => {
      const result = await updateShoppingItem(TOKEN_A, form({ itemId: "item-1", title: "" }));

      expect(result.success).toBe(false);
      expect(h.mockUpdateSet).not.toHaveBeenCalled();
    });
  });

  describe("toggleShoppingItem", () => {
    it("marks an item completed, reading and writing within event A", async () => {
      const result = await toggleShoppingItem(TOKEN_A, form({ itemId: "item-1", completed: "true" }));

      expect(result).toEqual({ success: true, data: undefined });
      const read = h.mockShoppingFindFirst.mock.calls[0]?.[0] as { where: unknown };
      expect(hasEq(read.where, "shoppingItems.eventId", "event-a")).toBe(true);
      expect(hasEq(read.where, "shoppingItems.orgId", "org-1")).toBe(true);
      expect(hasEq(lastShoppingUpdateWhere(), "shoppingItems.eventId", "event-a")).toBe(true);
      expect(h.mockUpdateSet).toHaveBeenCalledWith(
        schema.shoppingItems,
        expect.objectContaining({ status: "completed", completedAt: expect.any(String) }),
      );
    });

    it("reopens a completed item and clears completedAt", async () => {
      h.mockShoppingFindFirst.mockResolvedValue({ id: "item-1", status: "completed" });

      await toggleShoppingItem(TOKEN_A, form({ itemId: "item-1", completed: "false" }));

      expect(h.mockUpdateSet).toHaveBeenCalledWith(
        schema.shoppingItems,
        expect.objectContaining({ status: "open", completedAt: null }),
      );
    });

    it("rejects toggling a cancelled item", async () => {
      h.mockShoppingFindFirst.mockResolvedValue({ id: "item-1", status: "cancelled" });

      const result = await toggleShoppingItem(TOKEN_A, form({ itemId: "item-1", completed: "true" }));

      expect(result).toEqual({ success: false, error: "Cannot toggle a cancelled item" });
      expect(h.mockUpdateSet).not.toHaveBeenCalled();
    });

    it("is not found for a B item toggled from an A-rendered form", async () => {
      h.mockShoppingFindFirst.mockResolvedValue(undefined);

      const result = await toggleShoppingItem(TOKEN_A, form({ itemId: "item-b", completed: "true" }));

      expect(result).toEqual({ success: false, error: "Shopping item not found" });
      expect(h.mockUpdateSet).not.toHaveBeenCalled();
    });
  });

  describe("deleteShoppingItem", () => {
    it("deletes within the org and event A, and invalidates", async () => {
      const result = await deleteShoppingItem(TOKEN_A, form({ itemId: "item-1" }));

      expect(result).toEqual({ success: true, data: undefined });
      const where = h.mockDeleteWhere.mock.calls[0]?.[1];
      expect(hasEq(where, "shoppingItems.id", "item-1")).toBe(true);
      expect(hasEq(where, "shoppingItems.orgId", "org-1")).toBe(true);
      expect(hasEq(where, "shoppingItems.eventId", "event-a")).toBe(true);
      expect(h.mockInvalidateShopping).toHaveBeenCalled();
    });

    it("is not found for a B item deleted from an A-rendered form", async () => {
      h.mockReturning.mockResolvedValue([]);

      const result = await deleteShoppingItem(TOKEN_A, form({ itemId: "item-b" }));

      expect(result).toEqual({ success: false, error: "Shopping item not found" });
      expect(h.mockInvalidateShopping).not.toHaveBeenCalled();
    });
  });

  describe("convertToInventoryItem", () => {
    beforeEach(() => {
      h.mockShoppingFindFirst.mockResolvedValue({
        id: "item-1",
        title: "Propane Tank",
        quantity: 2,
        unitCost: "45.50",
        team: "kitchen",
      });
    });

    it("creates an org-level inventory item with a default location, and links the scoped item", async () => {
      h.mockInventoryLocationsInsertReturning.mockResolvedValue([{ id: "loc-unassigned" }]);
      h.mockInventoryItemsInsertReturning.mockResolvedValue([{ id: "inv-1" }]);

      const result = await convertToInventoryItem(TOKEN_A, form({ itemId: "item-1" }));

      expect(result).toEqual({ success: true, data: undefined });
      expect(h.mockInsertValues).toHaveBeenCalledWith(
        schema.inventoryLocations,
        expect.objectContaining({ orgId: "org-1", slug: "unassigned" }),
      );
      expect(h.mockInsertValues).toHaveBeenCalledWith(schema.inventoryItems, {
        name: "Propane Tank",
        category: "kitchen",
        quantityOnHand: 2,
        unitCost: "45.50",
        locationId: "loc-unassigned",
        orgId: "org-1",
      });
      expect(h.mockUpdateSet).toHaveBeenCalledWith(
        schema.shoppingItems,
        expect.objectContaining({ inventoryItemId: "inv-1" }),
      );
      expect(hasEq(lastShoppingUpdateWhere(), "shoppingItems.eventId", "event-a")).toBe(true);
      expect(h.mockInvalidateShopping).toHaveBeenCalled();
      expect(h.mockInvalidateInventory).toHaveBeenCalled();
    });

    it("falls back to the existing default location when the insert conflicts", async () => {
      h.mockInventoryLocationsInsertReturning.mockResolvedValue([]);
      h.mockInventoryLocationFindFirst.mockResolvedValue({ id: "loc-existing" });
      h.mockInventoryItemsInsertReturning.mockResolvedValue([{ id: "inv-2" }]);

      await convertToInventoryItem(TOKEN_A, form({ itemId: "item-1" }));

      expect(h.mockInsertValues).toHaveBeenCalledWith(
        schema.inventoryItems,
        expect.objectContaining({ locationId: "loc-existing" }),
      );
    });

    it("errors when the location insert conflicts and no existing location can be found", async () => {
      h.mockInventoryLocationsInsertReturning.mockResolvedValue([]);
      h.mockInventoryLocationFindFirst.mockResolvedValue(undefined);

      const result = await convertToInventoryItem(TOKEN_A, form({ itemId: "item-1" }));

      expect(result).toEqual({ success: false, error: "Failed to create or find default inventory location" });
    });

    it("links to an existing inventory item instead of creating one", async () => {
      h.mockInventoryItemFindFirst.mockResolvedValue({ id: "inv-existing" });

      const result = await convertToInventoryItem(
        TOKEN_A,
        form({ itemId: "item-1", existingInventoryItemId: "inv-existing" }),
      );

      expect(result).toEqual({ success: true, data: undefined });
      expect(h.mockInsertValues).not.toHaveBeenCalledWith(schema.inventoryItems, expect.anything());
      expect(h.mockUpdateSet).toHaveBeenCalledWith(
        schema.shoppingItems,
        expect.objectContaining({ inventoryItemId: "inv-existing" }),
      );
    });

    it("is not found for a shopping item outside the rendered scope", async () => {
      h.mockShoppingFindFirst.mockResolvedValue(undefined);

      const result = await convertToInventoryItem(TOKEN_A, form({ itemId: "item-b" }));

      expect(result).toEqual({ success: false, error: "Shopping item not found" });
      const read = h.mockShoppingFindFirst.mock.calls[0]?.[0] as { where: unknown };
      expect(hasEq(read.where, "shoppingItems.eventId", "event-a")).toBe(true);
    });

    it("converts from the org-wide inventory page within the org only, with no event scope", async () => {
      h.mockInventoryItemFindFirst.mockResolvedValue({ id: "inv-existing" });

      const result = await convertPurchasedItemToInventory(
        form({ itemId: "item-1", existingInventoryItemId: "inv-existing" }),
      );

      expect(result).toEqual({ success: true, data: undefined });
      expect(h.mockResolveScope).not.toHaveBeenCalled();
      const read = h.mockShoppingFindFirst.mock.calls[0]?.[0] as { where: unknown };
      expect(hasEq(read.where, "shoppingItems.id", "item-1")).toBe(true);
      expect(hasEq(read.where, "shoppingItems.orgId", "org-1")).toBe(true);
      expect(hasEq(lastShoppingUpdateWhere(), "shoppingItems.orgId", "org-1")).toBe(true);
      expect(h.mockHasAdminRole).toHaveBeenCalledWith("operations");
    });

    it("converts only a purchased, unlinked item from the org-wide page, in both the lookup and the update", async () => {
      h.mockInventoryItemFindFirst.mockResolvedValue({ id: "inv-existing" });

      await convertPurchasedItemToInventory(form({ itemId: "item-1", existingInventoryItemId: "inv-existing" }));

      const read = h.mockShoppingFindFirst.mock.calls[0]?.[0] as { where: unknown };
      for (const where of [read.where, lastShoppingUpdateWhere()]) {
        expect(hasEq(where, "shoppingItems.status", "completed")).toBe(true);
        expect(hasIsNull(where, "shoppingItems.inventoryItemId")).toBe(true);
      }
    });

    it("is not found for an open, cancelled or already converted item, with no inventory write", async () => {
      h.mockShoppingFindFirst.mockResolvedValue(undefined);

      const result = await convertPurchasedItemToInventory(form({ itemId: "item-open" }));

      expect(result).toEqual({ success: false, error: "Shopping item not found" });
      expect(h.mockInventoryItemsInsertReturning).not.toHaveBeenCalled();
      expect(h.mockUpdateSet).not.toHaveBeenCalled();
    });

    it("refuses an org-wide conversion from a delegate without the operations role, before any read or write", async () => {
      h.mockRequireAdminContext.mockResolvedValue({ ...ADMIN, role: "member" });
      h.mockHasAdminRole.mockResolvedValue(false);

      const result = await convertPurchasedItemToInventory(form({ itemId: "item-1" }));

      expect(result).toEqual({ success: false, error: "Operations role required." });
      expect(h.mockHasAdminRole).toHaveBeenCalledWith("operations");
      expect(h.mockShoppingFindFirst).not.toHaveBeenCalled();
      expect(h.mockInventoryItemsInsertReturning).not.toHaveBeenCalled();
      expect(h.mockUpdateSet).not.toHaveBeenCalled();
    });

    it("errors when linking to an inventory item that does not exist", async () => {
      h.mockInventoryItemFindFirst.mockResolvedValue(undefined);

      const result = await convertToInventoryItem(
        TOKEN_A,
        form({ itemId: "item-1", existingInventoryItemId: "inv-missing" }),
      );

      expect(result).toEqual({ success: false, error: "Inventory item not found" });
    });
  });
});
