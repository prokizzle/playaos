import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  remove: vi.fn(),
  update: vi.fn(),
  insert: vi.fn(),
  select: vi.fn(),
  where: vi.fn(),
  lockFor: vi.fn(),
  read: vi.fn(),
  assertWritable: vi.fn(),
  lockOrg: vi.fn(),
  lockYear: vi.fn(),
  link: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => {
  const db = {
    delete: m.remove,
    update: m.update,
    insert: m.insert,
    select: m.select,
  };
  return { dbAdmin: { ...db, transaction: async (fn: (tx: unknown) => unknown) => fn(db) } };
});
vi.mock("../queries/active-year", () => ({ getActiveYear: vi.fn() }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: m.assertWritable }));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: m.lockOrg, lockOrgYearOwnership: m.lockYear }));
vi.mock("../dates/link-year-dates", () => ({ linkYearDates: m.link }));
const { PgDialect } = await import("drizzle-orm/pg-core");
const { getActiveYear } = await import("../queries/active-year");
const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
const { listAdminImportantDates, updateAdminImportantDates } = await import("./important-dates-admin");
const EVENT = "33333333-3333-4333-8333-333333333333";
/** The row both the unlocked read and the row lock see. */
function rows(found: { id: string; eventId: string | null; isSystem: boolean }[]) {
  m.read.mockResolvedValue(found);
  m.lockFor.mockResolvedValue(found);
}
beforeEach(() => {
  vi.resetAllMocks();
  m.remove.mockReturnValue({ where: vi.fn() });
  m.update.mockReturnValue({ set: () => ({ where: vi.fn() }) });
  m.select.mockReturnValue({
    from: () => ({
      where: (condition: unknown) => {
        m.where(condition);
        // A list orders; a write reads its row unlocked, then locks it FOR (NO KEY) UPDATE.
        return {
          orderBy: async () => [],
          limit: () =>
            Object.assign(
              Promise.resolve().then(() => m.read()),
              { for: m.lockFor },
            ),
        };
      },
    }),
  });
});
it("lists the selected event's dates plus legacy dates of its camp-year provenance, as the portal does (playa-0i3qp.11.19)", async () => {
  await listAdminImportantDates("org", { year: 2027, eventId: EVENT });
  expect(getActiveYear).not.toHaveBeenCalled();
  const query = new PgDialect().sqlToQuery(m.where.mock.calls[0][0]);
  // The shared rule: a legacy NULL-event date is the event's only through its org-pinned provenance,
  // never by the scope's year alone (another event of the same year would reach it).
  expect(query.sql).toContain('"important_dates"."event_id" = $2 or ("important_dates"."event_id" is null and exists');
  expect(query.sql).toContain('lcy.org_id = $3 and lcy.event_id = $4 and lcy.source_year = "important_dates"."year"');
  expect(query.params).toEqual(["org", EVENT, "org", EVENT]);
});
it("lists the active camp year's unclaimed dates without a scope and conflicts when none is active", async () => {
  vi.mocked(getActiveYear).mockResolvedValueOnce({ year: 2026 } as never);
  await listAdminImportantDates("org");
  const query = new PgDialect().sqlToQuery(m.where.mock.calls[0][0]);
  // The annual path never lists a date an event has claimed.
  expect(query.sql).toContain('("important_dates"."event_id" is null and "important_dates"."year" = $2)');
  expect(query.params).toEqual(["org", 2026]);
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
it("an annual date takes the year-ownership lock first, inserts, then links the year (playa-0i3qp.11.81)", async () => {
  const calls: string[] = [];
  m.lockYear.mockImplementation(async () => void calls.push("org no key update"));
  m.lockOrg.mockImplementation(async () => void calls.push("org key share"));
  m.assertWritable.mockImplementation(async () => void calls.push("event share"));
  m.insert.mockReturnValue({ values: vi.fn(async () => void calls.push("insert")) });
  m.link.mockImplementation(async (_tx: unknown, _org: string, year: number) => void calls.push(`link ${year}`));
  const input = {
    title: "Regional gate",
    description: "",
    date: "2027-03-02",
    endDate: null,
    category: "event" as const,
    notifyDaysBefore: [],
  };

  await updateAdminImportantDates("org", { action: "create", input });

  expect(calls).toEqual(["org no key update", "insert", "link 2027"]);
});
it("re-checks the event under the org and event locks inside the insert's transaction", async () => {
  const calls: string[] = [];
  m.lockOrg.mockImplementation(async () => void calls.push("org key share"));
  m.assertWritable.mockImplementation(
    async (_tx: unknown, _org: string, eventId: string | null) => void calls.push(`event share ${eventId}`),
  );
  m.insert.mockReturnValue({ values: vi.fn(async () => void calls.push("insert")) });
  const input = {
    title: "Regional gate",
    description: "",
    date: "2027-03-02",
    endDate: null,
    category: "event" as const,
    notifyDaysBefore: [],
  };

  await updateAdminImportantDates("org", { action: "create", input, eventId: EVENT });

  expect(calls).toEqual(["org key share", `event share ${EVENT}`, "insert"]);
});
it("inserts nothing for an event archived after scope resolution", async () => {
  const values = vi.fn();
  m.insert.mockReturnValue({ values });
  m.assertWritable.mockRejectedValue(new EventReadOnlyError(EVENT));
  const input = {
    title: "Regional gate",
    description: "",
    date: "2027-03-02",
    endDate: null,
    category: "event" as const,
    notifyDaysBefore: [],
  };

  await expect(updateAdminImportantDates("org", { action: "create", input, eventId: EVENT })).rejects.toBeInstanceOf(
    EventReadOnlyError,
  );
  expect(values).not.toHaveBeenCalled();
});
it("does not delete protected system dates", async () => {
  rows([{ id: "date", eventId: null, isSystem: true }]);
  await expect(updateAdminImportantDates("org", { action: "delete", id: "date" })).rejects.toThrow(
    "System dates cannot be deleted",
  );
  expect(m.remove).not.toHaveBeenCalled();
});
it("does not edit missing or foreign dates", async () => {
  rows([]);
  await expect(updateAdminImportantDates("org", { action: "delete", id: "other" })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(m.remove).not.toHaveBeenCalled();
});
it("deletes ordinary dates", async () => {
  rows([{ id: "date", eventId: null, isSystem: false }]);
  await expect(updateAdminImportantDates("org", { action: "delete", id: "date" })).resolves.toEqual({ success: true });
  expect(m.remove).toHaveBeenCalledOnce();
  expect(m.lockFor).toHaveBeenCalledWith("update");
});
const INPUT = {
  title: "Gate",
  description: "",
  date: "2027-03-02",
  endDate: null,
  category: "event" as const,
  notifyDaysBefore: [],
};
it.each([
  ["update", { action: "update" as const, id: "date", input: INPUT }, "no key update"],
  ["delete", { action: "delete" as const, id: "date" }, "update"],
])("locks the %s row's event before the row itself (playa-0i3qp.11.2.35, playa-0i3qp.11.81)", async (_n, op, lock) => {
  rows([{ id: "date", eventId: EVENT, isSystem: false }]);
  await updateAdminImportantDates("org", op);
  expect(m.lockFor).toHaveBeenCalledWith(lock);
  expect(m.assertWritable).toHaveBeenCalledOnce();
  expect(m.assertWritable).toHaveBeenCalledWith(expect.anything(), "org", EVENT);
  // Event first: an event edit holds the event FOR UPDATE and then links date rows.
  expect(m.assertWritable.mock.invocationCallOrder[0]).toBeLessThan(m.lockFor.mock.invocationCallOrder[0] ?? 0);
});
it.each([
  ["update", { action: "update" as const, id: "date", input: INPUT }],
  ["delete", { action: "delete" as const, id: "date" }],
])("refuses to %s an archived event's date and writes nothing", async (_n, op) => {
  rows([{ id: "date", eventId: EVENT, isSystem: false }]);
  m.assertWritable.mockRejectedValue(new EventReadOnlyError(EVENT));
  await expect(updateAdminImportantDates("org", op)).rejects.toBeInstanceOf(EventReadOnlyError);
  expect(m.update).not.toHaveBeenCalled();
  expect(m.remove).not.toHaveBeenCalled();
});

it("checks the rendered event for a legacy NULL-event date reached through an event scope", async () => {
  const { lockWritableImportantDate } = await import("./important-dates-admin");
  rows([{ id: "date", eventId: null, isSystem: false }]);
  m.assertWritable.mockRejectedValue(new EventReadOnlyError(EVENT));
  const tx = { select: m.select } as unknown as Parameters<typeof lockWritableImportantDate>[0];

  await expect(
    lockWritableImportantDate(tx, "org", "date", { lock: "update", scopeEventId: EVENT }),
  ).rejects.toBeInstanceOf(EventReadOnlyError);
  expect(m.assertWritable).toHaveBeenCalledWith(tx, "org", EVENT);
});
it("keeps a NULL-event date annual when no event scope is passed", async () => {
  const { lockWritableImportantDate } = await import("./important-dates-admin");
  rows([{ id: "date", eventId: null, isSystem: false }]);
  const tx = { select: m.select } as unknown as Parameters<typeof lockWritableImportantDate>[0];

  await lockWritableImportantDate(tx, "org", "date", { lock: "update" });
  expect(m.assertWritable).toHaveBeenCalledWith(tx, "org", null);
});
it("prefers the row's own event over the rendered scope", async () => {
  const { lockWritableImportantDate } = await import("./important-dates-admin");
  rows([{ id: "date", eventId: "row-event", isSystem: false }]);
  const tx = { select: m.select } as unknown as Parameters<typeof lockWritableImportantDate>[0];

  await lockWritableImportantDate(tx, "org", "date", { lock: "update", scopeEventId: EVENT });
  expect(m.assertWritable).toHaveBeenCalledWith(tx, "org", "row-event");
});
it("checks the event the locked row names when a link moved it after the unlocked read (playa-0i3qp.11.81)", async () => {
  const { lockWritableImportantDate } = await import("./important-dates-admin");
  m.read.mockResolvedValue([{ id: "date", eventId: null, isSystem: false }]);
  m.lockFor.mockResolvedValue([{ id: "date", eventId: EVENT, isSystem: false }]);
  const tx = { select: m.select } as unknown as Parameters<typeof lockWritableImportantDate>[0];

  await lockWritableImportantDate(tx, "org", "date", { lock: "update" });
  expect(m.assertWritable.mock.calls).toEqual([
    [tx, "org", null],
    [tx, "org", EVENT],
  ]);
});
it("locks nothing when the unlocked read misses", async () => {
  const { lockWritableImportantDate } = await import("./important-dates-admin");
  rows([]);
  const tx = { select: m.select } as unknown as Parameters<typeof lockWritableImportantDate>[0];

  await expect(lockWritableImportantDate(tx, "org", "date", { lock: "update" })).resolves.toBeUndefined();
  expect(m.assertWritable).not.toHaveBeenCalled();
  expect(m.lockFor).not.toHaveBeenCalled();
});
