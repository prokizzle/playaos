import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockFindFirst, mockInsert, mockUpdate, mockValues, mockSet, mockWhere, mockTrack } =
  vi.hoisted(() => ({
    mockRequireAdminContext: vi.fn(),
    mockFindFirst: vi.fn(),
    mockInsert: vi.fn(),
    mockUpdate: vi.fn(),
    mockValues: vi.fn(),
    mockSet: vi.fn(),
    mockWhere: vi.fn(),
    mockTrack: vi.fn(),
  }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  // Match the repo auth-test pattern — mock both to prevent fall-through
  // to the real helper if a future code path adds requireOrgContext.
  requireOrgContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminKitchen: vi.fn() },
}));

vi.mock("@playa-os/portal-data/analytics", () => ({
  track: mockTrack,
  EVENTS: { MENU_ITEM_CREATED: "menu_item_created" },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { kitchenDailyNotes: { findFirst: mockFindFirst } },
    insert: mockInsert,
    update: mockUpdate,
  },
}));

const { updateDailyNotes, createMenuItem } = await import("./actions");

const dialect = new PgDialect();

/** Render a Drizzle where clause through Drizzle's own dialect, rather than walking its internals. */
function renderWhere(where: SQL) {
  const { sql, params } = dialect.sqlToQuery(where);
  return { sql, params: params as unknown[] };
}

interface NoteRow {
  id: string;
  orgId: string;
  year: number;
  date: string;
  eventId?: string | null;
}

/**
 * Stands in for the kitchen_daily_notes table so the existence check is exercised against real
 * data rather than a canned return value. Throws if the query omits org_id — that unscoped read
 * is exactly the bug this suite guards (PLA-1024), so it must fail loudly rather than pass.
 */
function seedNotes(rows: NoteRow[]) {
  mockFindFirst.mockImplementation(({ where }: { where: SQL }) => {
    const { sql, params } = renderWhere(where);
    if (!sql.includes("org_id")) {
      throw new Error("kitchen_daily_notes existence check is not org-scoped — cross-tenant read");
    }
    if (!sql.toLowerCase().includes('"kitchen_daily_notes"."event_id" is null')) {
      throw new Error("kitchen_daily_notes existence check includes event-scoped notes");
    }
    // Match on value membership rather than position, so reordering the and() args
    // cannot silently mis-map the lookup.
    const row = rows.find(
      (r) => r.eventId == null && params.includes(r.orgId) && params.includes(r.year) && params.includes(r.date),
    );
    return Promise.resolve(row ? { id: row.id } : undefined);
  });
}

function notesForm(overrides?: Record<string, string>) {
  const formData = new FormData();
  formData.set("notes", "Extra propane run");
  formData.set("headcount_estimate", "120");
  formData.set("vegan_count", "14");
  formData.set("vegetarian_count", "22");
  formData.set("gluten_free_count", "8");
  for (const [key, value] of Object.entries(overrides ?? {})) {
    formData.set(key, value);
  }
  return formData;
}

describe("updateDailyNotes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1" });
    mockValues.mockResolvedValue(undefined);
    mockWhere.mockResolvedValue(undefined);
    mockSet.mockReturnValue({ where: mockWhere });
    mockInsert.mockReturnValue({ values: mockValues });
    mockUpdate.mockReturnValue({ set: mockSet });
    seedNotes([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("requires admin context", async () => {
    const result = await updateDailyNotes("2026-08-20", notesForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("scopes the existence check to the caller's org", async () => {
    await updateDailyNotes("2026-08-20", notesForm());

    const [{ where }] = mockFindFirst.mock.calls[0];
    const { sql, params } = renderWhere(where);

    expect(sql).toContain('"kitchen_daily_notes"."org_id"');
    expect(sql).toContain('"kitchen_daily_notes"."year"');
    expect(sql).toContain('"kitchen_daily_notes"."date"');
    expect(params).toEqual(expect.arrayContaining(["org-1", 2026, "2026-08-20"]));
  });

  // The bug this issue exists for: a global UNIQUE(year, date) meant one org holding a note for a
  // date locked out every other org, and the action surfaced that as
  // "Kitchen notes for this date are held by another org".
  it("lets a second org save notes for a date another org already holds", async () => {
    seedNotes([{ id: "note-org-1", orgId: "org-1", year: 2026, date: "2026-08-20" }]);
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-2", profileId: "admin-2" });

    const result = await updateDailyNotes("2026-08-20", notesForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-2", year: 2026, date: "2026-08-20" }),
    );
  });

  it("updates in place when the caller's own org already has a note for that date", async () => {
    seedNotes([{ id: "note-org-1", orgId: "org-1", year: 2026, date: "2026-08-20" }]);

    const result = await updateDailyNotes("2026-08-20", notesForm({ notes: "Revised" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockSet).toHaveBeenCalledWith(expect.objectContaining({ notes: "Revised" }));

    const [updateWhere] = mockWhere.mock.calls[0];
    const { sql, params } = renderWhere(updateWhere);
    expect(sql).toContain('"kitchen_daily_notes"."org_id"');
    expect(params).toEqual(expect.arrayContaining(["org-1", 2026, "2026-08-20"]));
  });

  it("does not update an event note when saving annual notes for the same date", async () => {
    seedNotes([{ id: "event-note", orgId: "org-1", year: 2026, date: "2026-08-20", eventId: "event-1" }]);

    await updateDailyNotes("2026-08-20", notesForm());

    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockUpdate).not.toHaveBeenCalled();
    const [{ where }] = mockFindFirst.mock.calls[0];
    expect(renderWhere(where).sql.toLowerCase()).toContain('"kitchen_daily_notes"."event_id" is null');
  });

  // CLAUDE.md: derive year from the data, not the server clock. Saving a note dated in the next
  // year from a machine still on the old one must file it under the year in the date.
  it("derives year from the date rather than the server clock", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T23:00:00Z"));

    await updateDailyNotes("2027-01-02", notesForm());

    expect(mockValues).toHaveBeenCalledWith(expect.objectContaining({ year: 2027, date: "2027-01-02" }));

    const [{ where }] = mockFindFirst.mock.calls[0];
    expect(renderWhere(where).params).toEqual(expect.arrayContaining([2027]));
  });

  it("normalizes blank and unparseable numeric fields to null", async () => {
    await updateDailyNotes("2026-08-20", notesForm({ notes: "", headcount_estimate: "" }));

    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ notes: null, headcountEstimate: null, veganCount: 14 }),
    );
  });

  // Deriving year by slicing the string would otherwise send NaN to an integer column.
  it.each(["", "not-a-date", "2026-8-2", "20260820"])("rejects the malformed date %o", async (date) => {
    const result = await updateDailyNotes(date, notesForm());

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe("createMenuItem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1" });
    mockValues.mockResolvedValue(undefined);
    mockInsert.mockReturnValue({ values: mockValues });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function menuItemForm(date: string) {
    const formData = new FormData();
    formData.set("date", date);
    formData.set("meal_type", "dinner");
    formData.set("name", "Chili");
    return formData;
  }

  // Same clock-vs-data bug as updateDailyNotes, 124 lines up in the same file. menu_items has no
  // unique constraint, so this files the item under the wrong year rather than colliding.
  it("derives year from the date rather than the server clock", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T23:00:00Z"));

    await createMenuItem(menuItemForm("2027-01-02"));

    expect(mockValues).toHaveBeenCalledWith(expect.objectContaining({ year: 2027, date: "2027-01-02" }));
  });

  it("rejects a malformed date", async () => {
    const result = await createMenuItem(menuItemForm("nope"));

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  // formData.get returns FormDataEntryValue | null, so the `as string` cast is a lie whenever the
  // field is absent or a File. RegExp.test coerces rather than throwing, so the guard still yields
  // a VALIDATION result instead of a TypeError escaping withErrorHandling.
  it("rejects a missing or non-string date field", async () => {
    const missing = new FormData();
    missing.set("meal_type", "dinner");
    missing.set("name", "Chili");

    expect(await createMenuItem(missing)).toMatchObject({ success: false, code: "VALIDATION" });

    const asFile = new FormData();
    asFile.set("date", new File(["x"], "date.txt"));
    asFile.set("meal_type", "dinner");
    asFile.set("name", "Chili");

    expect(await createMenuItem(asFile)).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockInsert).not.toHaveBeenCalled();
  });
});
