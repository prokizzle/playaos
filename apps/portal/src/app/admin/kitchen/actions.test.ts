import { ForbiddenError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * Kitchen actions are thin adapters (ADR-132, playa-0i3qp.11.2.40). Each one admits an operations
 * admin, re-authorizes the scope token the page bound through resolveRenderedEventScope (never the
 * event cookie), parses the form, and hands the rendered scope to a portal-data writer. The writer
 * owns the transaction, the locks and the archived-event check (kitchen/writers.test.ts); the
 * row-level scoping runs against Postgres in archived-kitchen-shopping-write.integration.test.ts.
 */

const h = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  hasAdminRole: vi.fn(),
  resolveScope: vi.fn(),
  invalidate: vi.fn(),
  track: vi.fn(),
  createMenuItem: vi.fn(),
  updateMenuItem: vi.fn(),
  deactivateMenuItem: vi.fn(),
  addIngredient: vi.fn(),
  removeIngredient: vi.fn(),
  saveDailyNotes: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.requireAdminContext,
  requireOrgContext: h.requireAdminContext,
}));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.hasAdminRole }));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.resolveScope }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminKitchen: h.invalidate } }));
vi.mock("@playa-os/portal-data/analytics", () => ({
  track: h.track,
  EVENTS: { MENU_ITEM_CREATED: "menu_item_created" },
}));
vi.mock("@playa-os/portal-data/kitchen/writers", () => ({
  createMenuItem: h.createMenuItem,
  updateMenuItem: h.updateMenuItem,
  deactivateMenuItem: h.deactivateMenuItem,
  addIngredient: h.addIngredient,
  removeIngredient: h.removeIngredient,
  saveDailyNotes: h.saveDailyNotes,
}));

const { addIngredient, createMenuItem, deleteMenuItem, removeIngredient, updateDailyNotes, updateMenuItem } =
  await import("./actions");

const EVENT_A = eventScopeFixture({ id: "event-a" }, 2026);
const ANNUAL: RenderableEventScope = { kind: "annual", year: 2026 };
const ADMIN = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const ITEM = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const INGREDIENT = "16fd2706-8baf-433b-82eb-8c7fada847da";
const A_SCOPE = { year: 2026, eventId: "event-a" };
const ANNUAL_SCOPE = { year: 2026, eventId: null };

function notesForm(overrides?: Record<string, string>) {
  const formData = new FormData();
  formData.set("notes", "Extra propane run");
  formData.set("headcount_estimate", "120");
  formData.set("vegan_count", "14");
  formData.set("vegetarian_count", "22");
  formData.set("gluten_free_count", "8");
  for (const [key, value] of Object.entries(overrides ?? {})) formData.set(key, value);
  return formData;
}

function menuItemForm(date: string) {
  const formData = new FormData();
  formData.set("date", date);
  formData.set("meal_type", "dinner");
  formData.set("name", "Chili");
  return formData;
}

function ingredientForm() {
  const formData = new FormData();
  formData.set("ingredient", "Beans");
  formData.set("quantity_per_person", "0.25");
  formData.set("unit", "lb");
  return formData;
}

const writers = () => [
  h.createMenuItem,
  h.updateMenuItem,
  h.deactivateMenuItem,
  h.addIngredient,
  h.removeIngredient,
  h.saveDailyNotes,
];

beforeEach(() => {
  for (const mock of Object.values(h)) mock.mockReset();
  h.requireAdminContext.mockResolvedValue(ADMIN);
  h.hasAdminRole.mockResolvedValue(true);
  h.resolveScope.mockImplementation(async (_actor: unknown, token: unknown) => {
    if (token === "event-a") return EVENT_A;
    if (token === "annual:2026") return ANNUAL;
    throw new ForbiddenError("Event is not available");
  });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("kitchen action gate", () => {
  const calls: [string, () => Promise<unknown>][] = [
    ["createMenuItem", () => createMenuItem("event-a", menuItemForm("2026-08-20"))],
    ["updateMenuItem", () => updateMenuItem("event-a", ITEM, menuItemForm("2026-08-20"))],
    ["deleteMenuItem", () => deleteMenuItem("event-a", ITEM)],
    ["addIngredient", () => addIngredient("event-a", ITEM, ingredientForm())],
    ["removeIngredient", () => removeIngredient("event-a", INGREDIENT)],
    ["updateDailyNotes", () => updateDailyNotes("event-a", "2026-08-20", notesForm())],
  ];

  it.each(calls)("%s refuses an admin without the operations role before resolving scope", async (_name, call) => {
    h.hasAdminRole.mockResolvedValue(false);

    expect(await call()).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(h.hasAdminRole).toHaveBeenCalledWith("operations");
    expect(h.resolveScope).not.toHaveBeenCalled();
    for (const writer of writers()) expect(writer).not.toHaveBeenCalled();
  });

  it.each(calls)("%s refuses a token the resolver rejects", async (_name, call) => {
    h.resolveScope.mockRejectedValue(new ForbiddenError("Event is not available"));

    expect(await call()).toMatchObject({ success: false, code: "FORBIDDEN" });
    for (const writer of writers()) expect(writer).not.toHaveBeenCalled();
  });

  it("scopes an operations delegate as an organizer of their own org, for the manage check", async () => {
    h.requireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "delegate-1", role: "member" });

    await createMenuItem("event-a", menuItemForm("2026-08-20"));

    expect(h.resolveScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "delegate-1", role: "admin" },
      "event-a",
      "manage",
    );
  });

  it.each([
    ["updateMenuItem", () => updateMenuItem("event-a", "item-1", menuItemForm("2026-08-20"))],
    ["deleteMenuItem", () => deleteMenuItem("event-a", "item-1")],
    ["addIngredient", () => addIngredient("event-a", "item-1", ingredientForm())],
    ["removeIngredient", () => removeIngredient("event-a", "ing-1")],
  ])("%s rejects a malformed id before any write", async (_name, call) => {
    expect(await call()).toMatchObject({ success: false, code: "VALIDATION" });
    for (const writer of writers()) expect(writer).not.toHaveBeenCalled();
  });
});

describe("updateDailyNotes", () => {
  it("saves an event A note under event A and the scope's year, as the acting admin", async () => {
    expect(await updateDailyNotes("event-a", "2026-08-20", notesForm())).toEqual({ success: true, data: undefined });

    expect(h.saveDailyNotes).toHaveBeenCalledWith("org-1", A_SCOPE, "admin-1", "2026-08-20", {
      notes: "Extra propane run",
      headcountEstimate: 120,
      veganCount: 14,
      vegetarianCount: 22,
      glutenFreeCount: 8,
    });
    expect(h.invalidate).toHaveBeenCalled();
  });

  it("files annual notes under the configured year with no event, not the server clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-01-01T00:00:00Z"));

    await updateDailyNotes("annual:2026", "2026-08-20", notesForm());

    expect(h.saveDailyNotes.mock.calls[0]?.[1]).toEqual(ANNUAL_SCOPE);
  });

  it("rejects an annual note dated outside the scope's year", async () => {
    const result = await updateDailyNotes("annual:2026", "2027-08-20", notesForm());
    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(h.saveDailyNotes).not.toHaveBeenCalled();
  });

  it("normalizes blank and unparseable fields to null", async () => {
    await updateDailyNotes(
      "event-a",
      "2026-08-20",
      notesForm({
        notes: "",
        headcount_estimate: "",
        vegan_count: "lots",
        vegetarian_count: "",
        gluten_free_count: "",
      }),
    );

    expect(h.saveDailyNotes.mock.calls[0]?.[4]).toEqual({
      notes: null,
      headcountEstimate: null,
      veganCount: null,
      vegetarianCount: null,
      glutenFreeCount: null,
    });
  });

  it("surfaces the writer's archived-event refusal unchanged", async () => {
    h.saveDailyNotes.mockRejectedValue(new ForbiddenError("This event is archived and read-only"));
    expect(await updateDailyNotes("event-a", "2026-08-20", notesForm())).toMatchObject({
      success: false,
      code: "FORBIDDEN",
    });
    expect(h.invalidate).not.toHaveBeenCalled();
  });
});

describe("createMenuItem", () => {
  it("creates an event A item under event A and the scope's year", async () => {
    expect(await createMenuItem("event-a", menuItemForm("2026-08-20"))).toEqual({ success: true, data: undefined });

    expect(h.createMenuItem).toHaveBeenCalledWith("org-1", A_SCOPE, "admin-1", {
      name: "Chili",
      description: null,
      stationAssignment: null,
      leadAssignment: null,
      prepNotes: null,
      isVegan: false,
      isVegetarian: false,
      isGlutenFree: false,
      date: "2026-08-20",
      mealType: "dinner",
    });
    expect(h.track).toHaveBeenCalledWith("admin-1", "menu_item_created", {
      name: "Chili",
      mealType: "dinner",
      date: "2026-08-20",
    });
  });

  it("writes an annual item with no event under the configured year", async () => {
    await createMenuItem("annual:2026", menuItemForm("2026-08-20"));
    expect(h.createMenuItem.mock.calls[0]?.[1]).toEqual(ANNUAL_SCOPE);
  });

  it("rejects an annual item dated outside the scope's year", async () => {
    expect(await createMenuItem("annual:2026", menuItemForm("2025-08-20"))).toMatchObject({
      success: false,
      code: "VALIDATION",
    });
    expect(h.createMenuItem).not.toHaveBeenCalled();
  });

  it("rejects a malformed date", async () => {
    expect(await createMenuItem("event-a", menuItemForm("08/20/2026"))).toMatchObject({
      success: false,
      code: "VALIDATION",
    });
  });

  it("rejects a missing or non-string date field", async () => {
    const missing = menuItemForm("2026-08-20");
    missing.delete("date");
    const asFile = menuItemForm("2026-08-20");
    asFile.set("date", new Blob(["2026-08-20"]));

    expect(await createMenuItem("event-a", missing)).toMatchObject({ success: false, code: "VALIDATION" });
    expect(await createMenuItem("event-a", asFile)).toMatchObject({ success: false, code: "VALIDATION" });
    expect(h.createMenuItem).not.toHaveBeenCalled();
  });
});

describe.each([
  ["updateMenuItem", h.updateMenuItem, (token: string) => updateMenuItem(token, ITEM, menuItemForm("2026-08-20"))],
  ["deleteMenuItem", h.deactivateMenuItem, (token: string) => deleteMenuItem(token, ITEM)],
])("%s", (_name, writer, call) => {
  it("reaches the item through the rendered event's scope", async () => {
    expect(await call("event-a")).toEqual({ success: true, data: undefined });
    expect(writer.mock.calls[0]?.slice(0, 3)).toEqual(["org-1", A_SCOPE, ITEM]);
  });

  it("reaches the year's annual items on the annual path", async () => {
    await call("annual:2026");
    expect(writer.mock.calls[0]?.[1]).toEqual(ANNUAL_SCOPE);
  });

  it("is NOT_FOUND for an item outside the rendered scope", async () => {
    writer.mockRejectedValue(new NotFoundError("Menu item", ITEM));
    expect(await call("event-a")).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(h.invalidate).not.toHaveBeenCalled();
  });
});

describe("addIngredient", () => {
  it("hands the parent menu item and the parsed ingredient to the writer", async () => {
    expect(await addIngredient("event-a", ITEM, ingredientForm())).toEqual({ success: true, data: undefined });
    expect(h.addIngredient).toHaveBeenCalledWith("org-1", A_SCOPE, ITEM, {
      ingredient: "Beans",
      quantityPerPerson: "0.25",
      unit: "lb",
      notes: null,
    });
  });

  it("is NOT_FOUND when the parent item is outside the rendered scope", async () => {
    h.addIngredient.mockRejectedValue(new NotFoundError("Menu item", ITEM));
    expect(await addIngredient("event-a", ITEM, ingredientForm())).toMatchObject({
      success: false,
      code: "NOT_FOUND",
    });
  });
});

describe("removeIngredient", () => {
  it("removes an ingredient through the rendered scope", async () => {
    expect(await removeIngredient("event-a", INGREDIENT)).toEqual({ success: true, data: undefined });
    expect(h.removeIngredient).toHaveBeenCalledWith("org-1", A_SCOPE, INGREDIENT);
  });

  it("is NOT_FOUND for an ingredient outside the rendered scope", async () => {
    h.removeIngredient.mockRejectedValue(new NotFoundError("Ingredient", INGREDIENT));
    expect(await removeIngredient("event-a", INGREDIENT)).toMatchObject({ success: false, code: "NOT_FOUND" });
  });
});
