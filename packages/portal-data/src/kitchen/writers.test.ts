import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ShoppingItemPatch } from "../shopping/writers";
import type { MenuItemPatch } from "./writers";

/**
 * Lock order and input handling of the kitchen and shopping writers (playa-0i3qp.11.2.40). A fake
 * transaction records each step, so the order the lattice requires (event-row-lock-order.md) is
 * asserted on the calls the writer actually makes.
 */

const h = vi.hoisted(() => ({
  log: [] as string[],
  rows: [] as unknown[][],
  sets: [] as Record<string, unknown>[],
  inserts: [] as Record<string, unknown>[],
  lockedProfiles: new Set<string>(),
  eventWritable: vi.fn(),
}));

function tableName(table: unknown): string {
  return String((table as Record<symbol, unknown>)[Symbol.for("drizzle:Name")] ?? "?");
}

function fakeTx() {
  const select = () => {
    let table = "?";
    const chain = {
      from: (t: unknown) => {
        table = tableName(t);
        return chain;
      },
      innerJoin: () => chain,
      where: () => chain,
      limit: () => chain,
      for: (mode: string) => {
        h.log.push(`lock ${table} ${mode}`);
        return chain;
      },
      // biome-ignore lint/suspicious/noThenProperty: the Drizzle builder is awaited directly.
      then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve(h.rows.shift() ?? []).then(resolve),
    };
    return chain;
  };
  const insert = (t: unknown) => ({
    values: (values: Record<string, unknown>) => {
      h.log.push(`insert ${tableName(t)}`);
      h.inserts.push(values);
      const done = Promise.resolve([{ id: "new-id" }]);
      return Object.assign(done, {
        onConflictDoNothing: () => ({ returning: () => Promise.resolve(h.rows.shift() ?? []) }),
        returning: () => Promise.resolve(h.rows.shift() ?? [{ id: "new-id" }]),
      });
    },
  });
  const update = (t: unknown) => ({
    set: (values: Record<string, unknown>) => {
      h.log.push(`update ${tableName(t)}`);
      h.sets.push(values);
      return { where: () => Promise.resolve([]) };
    },
  });
  const del = (t: unknown) => ({
    where: () => {
      h.log.push(`delete ${tableName(t)}`);
      return Promise.resolve([]);
    },
  });
  return { select, insert, update, delete: del };
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(fakeTx()) },
}));
vi.mock("../participation/org-lock", () => ({
  lockOrgKeyShare: vi.fn(async () => {
    h.log.push("org");
  }),
}));
vi.mock("../shelters/profile-lock", () => ({
  lockShelterProfiles: vi.fn(async (_tx: unknown, _org: string, ids: string[]) => {
    h.log.push(`profiles ${ids.join(",")}`);
    return new Set(ids.filter((id) => h.lockedProfiles.has(id)));
  }),
}));
vi.mock("../org/event-writable", () => ({
  assertEventWritable: vi.fn(async (_tx: unknown, _org: string, eventId: string | null) => {
    h.log.push(`event ${eventId}`);
    h.eventWritable(eventId);
  }),
}));

const kitchen = await import("./writers");
const shopping = await import("../shopping/writers");

const EVENT = { year: 2027, eventId: "event-a" };
const ACTOR = "0f8fad5b-d9cb-469f-a165-70867728950e";
const ITEM = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

const PATCH: MenuItemPatch = {
  name: "Pancakes",
  description: null,
  stationAssignment: null,
  leadAssignment: null,
  prepNotes: null,
  isVegan: false,
  isVegetarian: true,
  isGlutenFree: false,
};

const SHOPPING_PATCH: ShoppingItemPatch = {
  title: "Rebar",
  quantity: 2,
  unitCost: null,
  store: null,
  notes: null,
  assigneeId: null,
  team: null,
  dueDate: null,
};

beforeEach(() => {
  h.log = [];
  h.rows = [];
  h.sets = [];
  h.inserts = [];
  h.lockedProfiles = new Set([ACTOR]);
  h.eventWritable.mockReset();
});

describe("kitchen writers", () => {
  it("creates a menu item after the org, the actor's profile and the event", async () => {
    await kitchen.createMenuItem("org-1", EVENT, ACTOR.toUpperCase(), {
      ...PATCH,
      date: "2027-08-25",
      mealType: "breakfast",
    });

    expect(h.log).toEqual(["org", `profiles ${ACTOR}`, "event event-a", "insert menu_items"]);
    expect(h.inserts[0]).toMatchObject({ createdBy: ACTOR, eventId: "event-a", year: 2027, orgId: "org-1" });
  });

  it("refuses an archived event before the insert", async () => {
    h.eventWritable.mockImplementation(() => {
      throw new Error("archived");
    });

    await expect(
      kitchen.createMenuItem("org-1", EVENT, ACTOR, { ...PATCH, date: "2027-08-25", mealType: "breakfast" }),
    ).rejects.toThrow("archived");
    expect(h.log).not.toContain("insert menu_items");
  });

  it("finds the actor's profile when the id arrives uppercase", async () => {
    await kitchen.saveDailyNotes("org-1", EVENT, ACTOR.toUpperCase(), "2027-08-25", {
      notes: null,
      headcountEstimate: 40,
      veganCount: null,
      vegetarianCount: null,
      glutenFreeCount: null,
    });

    expect(h.log).toEqual([
      "org",
      `profiles ${ACTOR}`,
      "lock kitchen_daily_notes no key update",
      "event event-a",
      "insert kitchen_daily_notes",
    ]);
  });

  it("edits a menu item's row before its event, with no scope column in the update", async () => {
    h.rows = [[{ id: ITEM, eventId: "event-a" }]];
    const sneaky = { ...PATCH, eventId: "event-b", year: 1999, orgId: "org-2" } as MenuItemPatch;

    await kitchen.updateMenuItem("org-1", EVENT, ITEM.toUpperCase(), sneaky);

    expect(h.log).toEqual(["lock menu_items no key update", "event event-a", "update menu_items"]);
    expect(h.sets[0]).not.toHaveProperty("eventId");
    expect(h.sets[0]).not.toHaveProperty("year");
    expect(h.sets[0]).not.toHaveProperty("orgId");
  });

  it("checks the parent menu item's own event before adding an ingredient", async () => {
    h.rows = [[{ id: ITEM, eventId: "event-a" }]];

    await kitchen.addIngredient("org-1", EVENT, ITEM, {
      ingredient: "flour",
      quantityPerPerson: null,
      unit: null,
      notes: null,
    });

    expect(h.log).toEqual(["org", "lock menu_items key share", "event event-a", "insert menu_ingredients"]);
    expect(h.inserts[0]).toMatchObject({ menuItemId: ITEM, eventId: "event-a" });
  });

  it("reports a missing menu item without writing", async () => {
    await expect(kitchen.deactivateMenuItem("org-1", EVENT, ITEM)).rejects.toThrow(/Menu item/);
    expect(h.log).toEqual(["lock menu_items no key update"]);
  });
});

describe("shopping writers", () => {
  it("adds an item after the org and the event", async () => {
    await shopping.addShoppingItem("org-1", EVENT, "Rebar");
    expect(h.log).toEqual(["org", "event event-a", "insert shopping_items"]);
  });

  it("locks an uppercase assignee by its lowercase id, then the row, event and participation", async () => {
    h.rows = [[{ id: ITEM, eventId: "event-a", status: "open" }], [{ id: ACTOR }]];

    await shopping.updateShoppingItem("org-1", EVENT, ITEM.toUpperCase(), {
      ...SHOPPING_PATCH,
      assigneeId: ACTOR.toUpperCase(),
    });

    expect(h.log).toEqual([
      "org",
      `profiles ${ACTOR}`,
      "lock shopping_items no key update",
      "event event-a",
      "lock event_participations share",
      "update shopping_items",
    ]);
    expect(h.sets[0]).toMatchObject({ assigneeId: ACTOR });
  });

  it("refuses an assignee who does not take part in the event", async () => {
    h.rows = [[{ id: ITEM, eventId: "event-a", status: "open" }], []];

    await expect(
      shopping.updateShoppingItem("org-1", EVENT, ITEM, { ...SHOPPING_PATCH, assigneeId: ACTOR }),
    ).rejects.toThrow("The assignee does not take part in this event");
    expect(h.log).not.toContain("update shopping_items");
  });

  it("never lets a patch move an item to another scope", async () => {
    h.rows = [[{ id: ITEM, eventId: "event-a", status: "open" }]];
    const sneaky = { ...SHOPPING_PATCH, eventId: "event-b", year: 1999 } as ShoppingItemPatch;

    await shopping.updateShoppingItem("org-1", EVENT, ITEM, sneaky);

    expect(h.sets[0]).not.toHaveProperty("eventId");
    expect(h.sets[0]).not.toHaveProperty("year");
  });

  it("keeps a cancelled item cancelled", async () => {
    h.rows = [[{ id: ITEM, eventId: "event-a", status: "cancelled" }]];
    await expect(shopping.toggleShoppingItem("org-1", EVENT, ITEM, true)).rejects.toThrow(/cancelled/);
    expect(h.log).not.toContain("update shopping_items");
  });

  it("locks the row FOR UPDATE to delete it", async () => {
    h.rows = [[{ id: ITEM, eventId: "event-a", status: "open" }]];
    await shopping.deleteShoppingItem("org-1", EVENT, ITEM);
    expect(h.log).toEqual(["lock shopping_items update", "event event-a", "delete shopping_items"]);
  });

  it("refuses the scoped conversion on an archived event", async () => {
    h.rows = [
      [{ id: ITEM, eventId: "event-a", status: "completed", title: "Rebar", quantity: 1, unitCost: null, team: null }],
    ];
    h.eventWritable.mockImplementation(() => {
      throw new Error("archived");
    });

    await expect(shopping.convertShoppingItemInScope("org-1", EVENT, ITEM, null)).rejects.toThrow("archived");
    expect(h.log.some((step) => step.startsWith("insert"))).toBe(false);
  });

  it("converts a purchased item from the inventory page without an event check", async () => {
    h.rows = [
      [
        {
          id: ITEM,
          eventId: "event-a",
          status: "completed",
          title: "Rebar",
          quantity: 3,
          unitCost: "4.00",
          team: "power",
        },
      ],
      [{ id: "location-1" }],
    ];

    await shopping.convertPurchasedShoppingItem("org-1", ITEM.toUpperCase(), null);

    expect(h.log).toEqual([
      "org",
      "lock shopping_items no key update",
      "insert inventory_locations",
      "insert inventory_items",
      "update shopping_items",
    ]);
    expect(h.inserts[1]).toMatchObject({
      name: "Rebar",
      category: "power",
      quantityOnHand: 3,
      locationId: "location-1",
    });
    expect(h.eventWritable).not.toHaveBeenCalled();
  });
  const PURCHASED = {
    id: ITEM,
    eventId: null,
    status: "completed",
    title: "Rope",
    quantity: null,
    unitCost: null,
    team: null,
  };

  it("falls back to the existing default location when its insert conflicts", async () => {
    h.rows = [[PURCHASED], [], [{ id: "location-old" }]];
    await shopping.convertPurchasedShoppingItem("org-1", ITEM, null);
    expect(h.inserts[1]).toMatchObject({ locationId: "location-old", category: "other", quantityOnHand: 0 });
  });

  it("errors when the location insert conflicts and no location can be found", async () => {
    h.rows = [[PURCHASED], [], []];
    await expect(shopping.convertPurchasedShoppingItem("org-1", ITEM, null)).rejects.toThrow(
      /default inventory location/,
    );
    expect(h.log).not.toContain("update shopping_items");
  });

  it("links an existing inventory item, found by its lowercase id", async () => {
    const stock = "16fd2706-8baf-433b-82eb-8c7fada847da";
    h.rows = [[PURCHASED], [{ id: stock }]];
    await shopping.convertPurchasedShoppingItem("org-1", ITEM, stock.toUpperCase());
    expect(h.log).toEqual([
      "org",
      "lock shopping_items no key update",
      "lock inventory_items key share",
      "update shopping_items",
    ]);
    expect(h.sets[0]).toMatchObject({ inventoryItemId: stock });
  });

  it("refuses to link an inventory item outside the org", async () => {
    h.rows = [[PURCHASED], []];
    await expect(
      shopping.convertPurchasedShoppingItem("org-1", ITEM, "16fd2706-8baf-433b-82eb-8c7fada847da"),
    ).rejects.toThrow(/Inventory item/);
    expect(h.log).not.toContain("update shopping_items");
  });
});
