import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  find: vi.fn(),
  remove: vi.fn(),
  update: vi.fn(),
  insert: vi.fn(),
  select: vi.fn(),
  where: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => {
  const db = {
    query: { importantDates: { findFirst: m.find } },
    delete: m.remove,
    update: m.update,
    insert: m.insert,
    select: m.select,
  };
  return { dbAdmin: { ...db, transaction: async (fn: (tx: unknown) => unknown) => fn(db) } };
});
vi.mock("../queries/active-year", () => ({ getActiveYear: vi.fn() }));
const { PgDialect } = await import("drizzle-orm/pg-core");
const { getActiveYear } = await import("../queries/active-year");
const { listAdminImportantDates, updateAdminImportantDates } = await import("./important-dates-admin");
const EVENT = "33333333-3333-4333-8333-333333333333";
beforeEach(() => {
  vi.resetAllMocks();
  m.remove.mockReturnValue({ where: vi.fn() });
  m.update.mockReturnValue({ set: () => ({ where: vi.fn() }) });
  m.select.mockReturnValue({
    from: () => ({
      where: (condition: unknown) => {
        m.where(condition);
        return { orderBy: async () => [] };
      },
    }),
  });
});
it("lists the selected event's dates plus the year's unscoped system and annual dates (ADR-132)", async () => {
  await listAdminImportantDates("org", { year: 2027, eventId: EVENT });
  expect(getActiveYear).not.toHaveBeenCalled();
  const query = new PgDialect().sqlToQuery(m.where.mock.calls[0][0]);
  expect(query.sql).toContain(
    '("important_dates"."event_id" = $2 or ("important_dates"."event_id" is null and "important_dates"."year" = $3))',
  );
  expect(query.params).toEqual(["org", EVENT, 2027]);
});
it("lists the active camp year's dates without a scope and conflicts when none is active", async () => {
  vi.mocked(getActiveYear).mockResolvedValueOnce({ year: 2026 } as never);
  await listAdminImportantDates("org");
  expect(new PgDialect().sqlToQuery(m.where.mock.calls[0][0]).params).toEqual(["org", 2026]);
  vi.mocked(getActiveYear).mockResolvedValueOnce(null);
  await expect(listAdminImportantDates("org")).rejects.toMatchObject({ code: "conflict" });
});
it("creates a date for the requested event with its own calendar year", async () => {
  const values = vi.fn();
  m.insert.mockReturnValue({ values });
  const input = {
    title: "Regional gate",
    description: "",
    date: "2027-03-02",
    endDate: null,
    category: "event" as const,
    notifyDaysBefore: [],
  };
  await updateAdminImportantDates("org", { action: "create", input, eventId: EVENT });
  expect(values).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org", eventId: EVENT, year: 2027 }));
  await updateAdminImportantDates("org", { action: "create", input });
  expect(values).toHaveBeenLastCalledWith(expect.objectContaining({ eventId: null }));
});
it("does not delete protected system dates", async () => {
  m.find.mockResolvedValue({ id: "date", isSystem: true });
  await expect(updateAdminImportantDates("org", { action: "delete", id: "date" })).rejects.toThrow(
    "System dates cannot be deleted",
  );
  expect(m.remove).not.toHaveBeenCalled();
});
it("does not edit missing or foreign dates", async () => {
  m.find.mockResolvedValue(undefined);
  await expect(updateAdminImportantDates("org", { action: "delete", id: "other" })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(m.remove).not.toHaveBeenCalled();
});
it("deletes ordinary dates", async () => {
  m.find.mockResolvedValue({ id: "date", isSystem: false });
  await expect(updateAdminImportantDates("org", { action: "delete", id: "date" })).resolves.toEqual({ success: true });
  expect(m.remove).toHaveBeenCalledOnce();
});
