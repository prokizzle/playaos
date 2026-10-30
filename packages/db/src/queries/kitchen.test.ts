import { beforeEach, describe, expect, it, vi } from "vitest";

const menuItemsQueryMock = vi.hoisted(() => ({ findMany: vi.fn(), findFirst: vi.fn() }));

vi.mock("../client", () => ({ dbAdmin: { query: { menuItems: menuItemsQueryMock } } }));

import { getMenuItemById, listMenuItems } from "./kitchen";

const legacyIngredient = { id: "legacy-ingredient", ingredient: "Beans" };
const eventIngredient = { id: "event-ingredient", ingredient: "Rice" };

beforeEach(() => vi.resetAllMocks());

describe("menu item ingredient relations", () => {
  it("loads legacy ingredients for menu items without an event", async () => {
    menuItemsQueryMock.findMany.mockResolvedValueOnce([
      { id: "legacy-menu", eventId: null, menuIngredients: [], legacyMenuIngredients: [legacyIngredient] },
    ]);

    const [row] = await listMenuItems("org-1", { year: 2026 });

    expect(row.menuIngredients).toEqual([legacyIngredient]);
    expect(menuItemsQueryMock.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        with: expect.objectContaining({
          menuIngredients: expect.any(Object),
          legacyMenuIngredients: expect.any(Object),
        }),
      }),
    );
  });

  it("loads same-event ingredients for event menu items", async () => {
    menuItemsQueryMock.findFirst.mockResolvedValueOnce({
      id: "event-menu",
      eventId: "event-1",
      menuIngredients: [eventIngredient],
      legacyMenuIngredients: [],
    });

    const row = await getMenuItemById("event-menu", "org-1");

    expect(row?.menuIngredients).toEqual([eventIngredient]);
  });
});
