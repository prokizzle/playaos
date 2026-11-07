import { kitchenDailyNotes, menuIngredients, menuItems } from "@playa-os/db/schema";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * Kitchen writes land in the scope the page rendered (ADR-132). The page binds a scope token; the
 * action re-authorizes it through resolveRenderedEventScope, never the event cookie. An event token
 * stamps that event and its year; the annual token stamps the configured year and no event. A by-id
 * edit or delete outside the rendered scope is NOT_FOUND, so an event A form cannot reach event B's
 * rows or the annual rows.
 */

const h = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  hasAdminRole: vi.fn(),
  resolveScope: vi.fn(),
  notesFindFirst: vi.fn(),
  menuFindFirst: vi.fn(),
  insertValues: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  returning: vi.fn(),
  selectJoinOn: vi.fn(),
  selectWhere: vi.fn(),
  selectRows: vi.fn(),
  deleteWhere: vi.fn(),
  invalidate: vi.fn(),
  track: vi.fn(),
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

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      kitchenDailyNotes: { findFirst: h.notesFindFirst },
      menuItems: { findFirst: h.menuFindFirst },
    },
    insert: (table: unknown) => ({
      values: async (values: unknown) => {
        h.insertValues(table, values);
      },
    }),
    update: (table: unknown) => ({
      set: (values: unknown) => {
        h.updateSet(table, values);
        return {
          where: (where: SQL) => {
            h.updateWhere(where);
            return Object.assign(Promise.resolve(undefined), { returning: async () => h.returning() });
          },
        };
      },
    }),
    select: () => ({
      from: () => ({
        innerJoin: (_table: unknown, on: SQL) => {
          h.selectJoinOn(on);
          return {
            where: (where: SQL) => {
              h.selectWhere(where);
              return { limit: async () => h.selectRows() };
            },
          };
        },
      }),
    }),
    delete: () => ({
      where: async (where: SQL) => {
        h.deleteWhere(where);
      },
    }),
  },
}));

const { addIngredient, createMenuItem, deleteMenuItem, removeIngredient, updateDailyNotes, updateMenuItem } =
  await import("./actions");

const EVENT_A = eventScopeFixture({ id: "event-a" }, 2026);
const EVENT_B = eventScopeFixture({ id: "event-b" }, 2026);
const ANNUAL: RenderableEventScope = { kind: "annual", year: 2026 };
const ADMIN = { orgId: "org-1", profileId: "admin-1", role: "admin" };

const dialect = new PgDialect();

/** Render a Drizzle where clause through Drizzle's own dialect, rather than walking its internals. */
function render(where: SQL) {
  const { sql, params } = dialect.sqlToQuery(where);
  return { sql: sql.toLowerCase(), params: params as unknown[] };
}

const lastArg = (mock: ReturnType<typeof vi.fn>): SQL => {
  const call = mock.mock.calls.at(-1);
  if (!call) throw new Error("expected a call");
  return call[0] as SQL;
};

interface NoteRow {
  id: string;
  orgId: string;
  year: number;
  date: string;
  eventId: string | null;
}

/**
 * Stands in for kitchen_daily_notes so the existence check runs against data, not a canned return.
 * An unscoped org read is the PLA-1024 bug and an annual read without `event_id IS NULL` would
 * update an event's note, so both fail loudly instead of passing.
 */
function seedNotes(rows: NoteRow[]) {
  h.notesFindFirst.mockImplementation(async ({ where }: { where: SQL }) => {
    const { sql, params } = render(where);
    if (!sql.includes('"kitchen_daily_notes"."org_id"')) throw new Error("existence check is not org-scoped");
    const annual = sql.includes('"kitchen_daily_notes"."event_id" is null');
    const row = rows.find(
      (r) =>
        params.includes(r.orgId) &&
        params.includes(r.date) &&
        (annual ? r.eventId === null && params.includes(r.year) : r.eventId !== null && params.includes(r.eventId)),
    );
    return row ? { id: row.id } : undefined;
  });
}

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

function writesTo(table: unknown) {
  return h.insertValues.mock.calls.filter(([target]) => target === table).map(([, values]) => values);
}

beforeEach(() => {
  for (const mock of Object.values(h)) mock.mockReset();
  h.requireAdminContext.mockResolvedValue(ADMIN);
  h.hasAdminRole.mockResolvedValue(true);
  h.resolveScope.mockImplementation(async (_actor: unknown, token: unknown) => {
    if (token === "event-a") return EVENT_A;
    if (token === "event-b") return EVENT_B;
    if (token === "annual:2026") return ANNUAL;
    throw new ForbiddenError("Event is not available");
  });
  h.returning.mockResolvedValue([{ id: "item-1" }]);
  h.selectRows.mockResolvedValue([{ id: "ing-1" }]);
  seedNotes([]);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("kitchen action gate", () => {
  const calls: [string, () => Promise<unknown>][] = [
    ["createMenuItem", () => createMenuItem("event-a", menuItemForm("2026-08-20"))],
    ["updateMenuItem", () => updateMenuItem("event-a", "item-1", menuItemForm("2026-08-20"))],
    ["deleteMenuItem", () => deleteMenuItem("event-a", "item-1")],
    ["addIngredient", () => addIngredient("event-a", "item-1", ingredientForm())],
    ["removeIngredient", () => removeIngredient("event-a", "ing-1")],
    ["updateDailyNotes", () => updateDailyNotes("event-a", "2026-08-20", notesForm())],
  ];

  it.each(calls)("%s refuses an admin without the operations role before resolving scope", async (_name, call) => {
    h.hasAdminRole.mockResolvedValue(false);

    expect(await call()).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(h.hasAdminRole).toHaveBeenCalledWith("operations");
    expect(h.resolveScope).not.toHaveBeenCalled();
    expect(h.insertValues).not.toHaveBeenCalled();
    expect(h.updateSet).not.toHaveBeenCalled();
    expect(h.deleteWhere).not.toHaveBeenCalled();
  });

  it.each(calls)("%s refuses a token the resolver rejects", async (_name, call) => {
    h.resolveScope.mockRejectedValue(new ForbiddenError("Event is not available"));

    expect(await call()).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(h.insertValues).not.toHaveBeenCalled();
    expect(h.updateSet).not.toHaveBeenCalled();
    expect(h.deleteWhere).not.toHaveBeenCalled();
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
});

describe("updateDailyNotes", () => {
  it("persists a note saved from an event A form with event_id A and the scope's year", async () => {
    const result = await updateDailyNotes("event-a", "2026-08-20", notesForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(writesTo(kitchenDailyNotes)).toEqual([
      expect.objectContaining({ orgId: "org-1", eventId: "event-a", year: 2026, date: "2026-08-20" }),
    ]);
    const { sql, params } = render(h.notesFindFirst.mock.calls[0][0].where);
    expect(sql).toContain('"kitchen_daily_notes"."event_id" = $');
    expect(sql).not.toContain("is null");
    expect(params).toEqual(expect.arrayContaining(["org-1", "event-a", "2026-08-20"]));
    expect(h.invalidate).toHaveBeenCalled();
  });

  it("updates A's own note in place and leaves B's note for the same date alone", async () => {
    seedNotes([
      { id: "note-b", orgId: "org-1", year: 2026, date: "2026-08-20", eventId: "event-b" },
      { id: "note-a", orgId: "org-1", year: 2026, date: "2026-08-20", eventId: "event-a" },
    ]);

    await updateDailyNotes("event-a", "2026-08-20", notesForm({ notes: "Revised" }));

    expect(h.insertValues).not.toHaveBeenCalled();
    expect(h.updateSet).toHaveBeenCalledWith(kitchenDailyNotes, expect.objectContaining({ notes: "Revised" }));
    const { sql, params } = render(lastArg(h.updateWhere));
    expect(sql).toContain('"kitchen_daily_notes"."org_id"');
    expect(params).toEqual(expect.arrayContaining(["note-a", "org-1"]));
    expect(params).not.toContain("note-b");
  });

  it("inserts an annual note with no event, and does not update an event's note for that date", async () => {
    seedNotes([{ id: "event-note", orgId: "org-1", year: 2026, date: "2026-08-20", eventId: "event-a" }]);

    await updateDailyNotes("annual:2026", "2026-08-20", notesForm());

    expect(h.updateSet).not.toHaveBeenCalled();
    expect(writesTo(kitchenDailyNotes)).toEqual([expect.objectContaining({ eventId: null, year: 2026 })]);
    const { sql, params } = render(h.notesFindFirst.mock.calls[0][0].where);
    expect(sql).toContain('"kitchen_daily_notes"."event_id" is null');
    expect(params).toEqual(expect.arrayContaining(["org-1", 2026, "2026-08-20"]));
  });

  it("lets a second org save annual notes for a date another org already holds", async () => {
    seedNotes([{ id: "note-org-1", orgId: "org-1", year: 2026, date: "2026-08-20", eventId: null }]);
    h.requireAdminContext.mockResolvedValue({ orgId: "org-2", profileId: "admin-2", role: "admin" });

    await updateDailyNotes("annual:2026", "2026-08-20", notesForm());

    expect(h.updateSet).not.toHaveBeenCalled();
    expect(writesTo(kitchenDailyNotes)).toEqual([expect.objectContaining({ orgId: "org-2", year: 2026 })]);
  });

  it("files annual notes under the configured active year, not the server clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));

    await updateDailyNotes("annual:2026", "2026-08-20", notesForm());

    expect(writesTo(kitchenDailyNotes)).toEqual([expect.objectContaining({ year: 2026 })]);
    const { params } = render(h.notesFindFirst.mock.calls[0][0].where);
    expect(params).toContain(2026);
    expect(params).not.toContain(2031);
  });

  it("rejects an annual note dated outside the scope's year", async () => {
    const result = await updateDailyNotes("annual:2026", "2027-01-02", notesForm());

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(h.insertValues).not.toHaveBeenCalled();
  });

  it("normalizes blank and unparseable numeric fields to null", async () => {
    await updateDailyNotes("event-a", "2026-08-20", notesForm({ notes: "", headcount_estimate: "" }));

    expect(writesTo(kitchenDailyNotes)).toEqual([
      expect.objectContaining({ notes: null, headcountEstimate: null, veganCount: 14 }),
    ]);
  });

  it.each(["", "not-a-date", "2026-8-2", "20260820"])("rejects the malformed date %o", async (date) => {
    const result = await updateDailyNotes("event-a", date, notesForm());

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(h.insertValues).not.toHaveBeenCalled();
    expect(h.updateSet).not.toHaveBeenCalled();
  });
});

describe("createMenuItem", () => {
  it("persists an item created from an event A form with event_id A and the scope's year", async () => {
    const result = await createMenuItem("event-a", menuItemForm("2026-08-20"));

    expect(result).toEqual({ success: true, data: undefined });
    expect(writesTo(menuItems)).toEqual([
      expect.objectContaining({ orgId: "org-1", eventId: "event-a", year: 2026, date: "2026-08-20", name: "Chili" }),
    ]);
  });

  it("writes an annual item with no event under the configured year, not the server clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));

    await createMenuItem("annual:2026", menuItemForm("2026-08-20"));

    expect(writesTo(menuItems)).toEqual([expect.objectContaining({ eventId: null, year: 2026 })]);
  });

  it("rejects an annual item dated outside the scope's year", async () => {
    const result = await createMenuItem("annual:2026", menuItemForm("2027-01-02"));

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(h.insertValues).not.toHaveBeenCalled();
  });

  it("rejects a malformed date", async () => {
    expect(await createMenuItem("event-a", menuItemForm("nope"))).toMatchObject({
      success: false,
      code: "VALIDATION",
    });
    expect(h.insertValues).not.toHaveBeenCalled();
  });

  // formData.get returns FormDataEntryValue | null, so a missing field or a File must still be a
  // VALIDATION result rather than a TypeError escaping withErrorHandling.
  it("rejects a missing or non-string date field", async () => {
    const missing = menuItemForm("2026-08-20");
    missing.delete("date");
    const asFile = menuItemForm("2026-08-20");
    asFile.set("date", new File(["x"], "date.txt"));

    expect(await createMenuItem("event-a", missing)).toMatchObject({ success: false, code: "VALIDATION" });
    expect(await createMenuItem("event-a", asFile)).toMatchObject({ success: false, code: "VALIDATION" });
    expect(h.insertValues).not.toHaveBeenCalled();
  });
});

describe.each([
  ["updateMenuItem", (token: string) => updateMenuItem(token, "item-1", menuItemForm("2026-08-20"))],
  ["deleteMenuItem", (token: string) => deleteMenuItem(token, "item-1")],
])("%s", (_name, call) => {
  it("only reaches the item inside the rendered event", async () => {
    expect(await call("event-a")).toEqual({ success: true, data: undefined });

    const { sql, params } = render(lastArg(h.updateWhere));
    expect(sql).toContain('"menu_items"."org_id"');
    expect(sql).toContain('"menu_items"."event_id" = $');
    expect(params).toEqual(expect.arrayContaining(["item-1", "org-1", "event-a"]));
    expect(h.invalidate).toHaveBeenCalled();
  });

  it("is NOT_FOUND for an item outside the rendered scope", async () => {
    h.returning.mockResolvedValue([]);

    expect(await call("event-a")).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(h.invalidate).not.toHaveBeenCalled();
  });

  it("only reaches the year's annual items on the annual path", async () => {
    await call("annual:2026");

    const { sql, params } = render(lastArg(h.updateWhere));
    expect(sql).toContain('"menu_items"."event_id" is null');
    expect(params).toEqual(expect.arrayContaining(["item-1", "org-1", 2026]));
  });
});

describe("addIngredient", () => {
  it("copies event A from its in-scope parent menu item", async () => {
    h.menuFindFirst.mockResolvedValue({ id: "item-1", eventId: "event-a" });

    expect(await addIngredient("event-a", "item-1", ingredientForm())).toEqual({ success: true, data: undefined });

    expect(writesTo(menuIngredients)).toEqual([
      expect.objectContaining({ orgId: "org-1", menuItemId: "item-1", eventId: "event-a", ingredient: "Beans" }),
    ]);
    const { sql, params } = render(h.menuFindFirst.mock.calls[0][0].where);
    expect(sql).toContain('"menu_items"."event_id" = $');
    expect(params).toEqual(expect.arrayContaining(["item-1", "org-1", "event-a"]));
  });

  it("writes no event for an annual parent", async () => {
    h.menuFindFirst.mockResolvedValue({ id: "item-1", eventId: null });

    await addIngredient("annual:2026", "item-1", ingredientForm());

    expect(writesTo(menuIngredients)).toEqual([expect.objectContaining({ eventId: null })]);
    expect(render(h.menuFindFirst.mock.calls[0][0].where).sql).toContain('"menu_items"."event_id" is null');
  });

  it("is NOT_FOUND when the parent item is outside the rendered scope", async () => {
    h.menuFindFirst.mockResolvedValue(undefined);

    expect(await addIngredient("event-a", "item-b", ingredientForm())).toMatchObject({
      success: false,
      code: "NOT_FOUND",
    });
    expect(h.insertValues).not.toHaveBeenCalled();
  });
});

describe("removeIngredient", () => {
  it("deletes an ingredient whose menu item is in the rendered event", async () => {
    expect(await removeIngredient("event-a", "ing-1")).toEqual({ success: true, data: undefined });

    const lookup = render(lastArg(h.selectWhere));
    expect(lookup.sql).toContain('"menu_items"."event_id" = $');
    expect(lookup.params).toEqual(expect.arrayContaining(["ing-1", "org-1", "event-a"]));
    expect(render(lastArg(h.selectJoinOn)).sql).toContain('"menu_items"."org_id"');
    const { sql, params } = render(lastArg(h.deleteWhere));
    expect(sql).toContain('"menu_ingredients"."org_id"');
    expect(params).toEqual(expect.arrayContaining(["ing-1", "org-1"]));
  });

  it("is NOT_FOUND for an ingredient outside the rendered scope", async () => {
    h.selectRows.mockResolvedValue([]);

    expect(await removeIngredient("event-a", "ing-b")).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(h.deleteWhere).not.toHaveBeenCalled();
  });
});
