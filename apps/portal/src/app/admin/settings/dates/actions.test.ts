import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Important-dates mutations run on `dbAdmin` (RLS bypassed), so each must carry the session org
 * and the rendered event scope (ADR-132). WHERE clauses are compiled with PgDialect so the bound
 * columns and params are asserted, not assumed.
 */

const h = vi.hoisted(() => ({
  mockInsertValues: vi.fn(),
  mockUpdateSet: vi.fn(),
  mockUpdateWhere: vi.fn(),
  mockUpdateReturning: vi.fn(),
  mockDeleteWhere: vi.fn(),
  mockDeleteReturning: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockResolveRendered: vi.fn(),
  mockSettingsDates: vi.fn(),
  mockRegenerate: vi.fn(),
  mockLock: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => {
  const writer = {
    insert: () => ({ values: h.mockInsertValues }),
    update: () => ({
      set: (values: unknown) => {
        h.mockUpdateSet(values);
        return {
          where: (where: unknown) => {
            h.mockUpdateWhere(where);
            return { returning: h.mockUpdateReturning };
          },
        };
      },
    }),
    delete: () => ({
      where: (where: unknown) => {
        h.mockDeleteWhere(where);
        return { returning: h.mockDeleteReturning };
      },
    }),
  };
  // The update and delete run in a transaction; the fake hands the same writer to the callback.
  return { dbAdmin: { ...writer, transaction: (run: (tx: unknown) => unknown) => run(writer) } };
});
/** The row lock and archived check (playa-0i3qp.11.2.35); `options.where` is the rendered scope. */
// The insert's own locking and archived-event refusal are tested in important-dates-admin.test.ts.
vi.mock("@playa-os/portal-data/settings/important-dates-admin", () => ({
  lockWritableImportantDate: h.mockLock,
  insertImportantDate: (orgId: string, values: Record<string, unknown>) => h.mockInsertValues({ ...values, orgId }),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.mockResolveRendered }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { settingsDates: h.mockSettingsDates } }));
vi.mock("@playa-os/portal-data/calendar/feed-token", () => ({ regenerateCalendarFeedToken: h.mockRegenerate }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { EventReadOnlyError, ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { createImportantDate, deleteImportantDate, regenerateCalendarFeed, updateImportantDate } from "./actions";

const ADMIN = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Event A" }, 2026);
const ANNUAL = { kind: "annual", year: 2026 } as const;

/** Compile a WHERE with whitespace collapsed, so assertions read the predicate, not the template's line breaks. */
function render(where: unknown) {
  const query = new PgDialect().sqlToQuery(where as SQL);
  return { sql: query.sql.replace(/\s+/g, " "), params: query.params };
}

const LEGACY_PROVENANCE =
  'exists ( select 1 from legacy_camp_year_details lcy where lcy.org_id = $4 and lcy.event_id = $5 and lcy.source_year = "important_dates"."year" and not exists ( select 1 from legacy_camp_year_details lcy_other where lcy_other.org_id = lcy.org_id and lcy_other.source_year = lcy.source_year and lcy_other.event_id <> lcy.event_id ) )';

function form(overrides: Record<string, string> = {}, checks: string[] = []): FormData {
  const fd = new FormData();
  fd.set("title", overrides.title ?? "Gate Opens");
  fd.set("description", overrides.description ?? "");
  fd.set("date", overrides.date ?? "2026-08-23");
  if (overrides.end_date !== undefined) fd.set("end_date", overrides.end_date);
  fd.set("category", overrides.category ?? "event");
  if (overrides.notify_days !== undefined) fd.set("notify_days", overrides.notify_days);
  for (const c of checks) fd.set(c, "on");
  return fd;
}

function expectNoWrites() {
  expect(h.mockInsertValues).not.toHaveBeenCalled();
  expect(h.mockUpdateSet).not.toHaveBeenCalled();
  expect(h.mockDeleteWhere).not.toHaveBeenCalled();
  expect(h.mockSettingsDates).not.toHaveBeenCalled();
}

beforeEach(() => {
  for (const mock of Object.values(h)) mock.mockReset();
  h.mockRequireAdminContext.mockResolvedValue(ADMIN);
  h.mockRequireOrgContext.mockResolvedValue(ADMIN);
  h.mockResolveRendered.mockResolvedValue(EVENT_A);
  h.mockInsertValues.mockResolvedValue(undefined);
  h.mockUpdateReturning.mockResolvedValue([{ id: "date-1" }]);
  h.mockDeleteReturning.mockResolvedValue([{ id: "date-1" }]);
  h.mockRegenerate.mockResolvedValue(undefined);
  h.mockLock.mockResolvedValue({ id: "date-1", eventId: "event-a", isSystem: false });
});

/** The scope predicate the action handed the row lock, and the id it locked. */
function lockedScope() {
  const [, orgId, id, options] = h.mockLock.mock.calls[0] ?? [];
  return { orgId, id, lock: options?.lock, scopeEventId: options?.scopeEventId, ...render(options?.where) };
}

const EVENT_A_SCOPE = `("important_dates"."event_id" = $1 or ("important_dates"."event_id" is null and ${LEGACY_PROVENANCE.replace("$4", "$2").replace("$5", "$3")}))`;

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("createImportantDate", () => {
  it("persists the event and its year from an event token, and parses notify days", async () => {
    const result = await createImportantDate(
      "event-a",
      form({ date: "2026-08-23", notify_days: "30, 7, x" }, ["is_visible_checked"]),
    );

    expect(result.success).toBe(true);
    expect(h.mockResolveRendered).toHaveBeenCalledWith(ADMIN, "event-a", "manage");
    expect(h.mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Gate Opens",
        date: "2026-08-23",
        orgId: "org-1",
        eventId: "event-a",
        year: 2026,
        isVisible: true,
        notifyDaysBefore: [30, 7],
      }),
    );
    expect(h.mockSettingsDates).toHaveBeenCalledOnce();
  });

  it("accepts an event date from an earlier year, keeping the event's year", async () => {
    const result = await createImportantDate("event-a", form({ date: "2025-11-01" }));

    expect(result.success).toBe(true);
    expect(h.mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ date: "2025-11-01", eventId: "event-a", year: 2026 }),
    );
  });

  it("writes an annual row with no event and the annual year, never the server clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    h.mockResolveRendered.mockResolvedValue(ANNUAL);

    const result = await createImportantDate("annual:2026", form({ date: "2026-08-23" }));

    expect(result.success).toBe(true);
    expect(h.mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: null, year: 2026 }));
  });

  it("rejects an annual date outside the annual year with VALIDATION", async () => {
    h.mockResolveRendered.mockResolvedValue(ANNUAL);

    const result = await createImportantDate("annual:2026", form({ date: "2027-01-05" }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expectNoWrites();
  });

  it("rejects an annual end date outside the annual year with VALIDATION", async () => {
    h.mockResolveRendered.mockResolvedValue(ANNUAL);

    const result = await createImportantDate("annual:2026", form({ date: "2026-12-30", end_date: "2027-01-02" }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expectNoWrites();
  });

  it("accepts an event end date in a later year than the event", async () => {
    const result = await createImportantDate("event-a", form({ date: "2026-12-30", end_date: "2027-01-02" }));

    expect(result.success).toBe(true);
    expect(h.mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ endDate: "2027-01-02", year: 2026 }));
  });

  it.each<Record<string, string>>([{ date: "2026-08-25", end_date: "2026-08-24" }, { date: "not-a-date" }])(
    "rejects malformed or inverted dates %o with VALIDATION",
    async (overrides) => {
      const result = await createImportantDate("event-a", form(overrides));

      expect(result.success).toBe(false);
      if (!result.success) expect(result.code).toBe("VALIDATION");
      expectNoWrites();
    },
  );

  it("writes nothing when the rendered scope no longer authorizes", async () => {
    h.mockResolveRendered.mockRejectedValue(new ForbiddenError("Event is not available"));

    const result = await createImportantDate("event-b", form());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("FORBIDDEN");
    expectNoWrites();
  });

  it("is admin-gated before the scope resolves", async () => {
    h.mockRequireAdminContext.mockRejectedValue(new ForbiddenError());

    const result = await createImportantDate("event-a", form());

    expect(result.success).toBe(false);
    expect(h.mockResolveRendered).not.toHaveBeenCalled();
    expectNoWrites();
  });

  it("scopes a delegated admin admitted by requireAdminContext as an organizer", async () => {
    h.mockRequireAdminContext.mockResolvedValue({ ...ADMIN, role: "member" });

    await createImportantDate("event-a", form());

    expect(h.mockResolveRendered).toHaveBeenCalledWith(ADMIN, "event-a", "manage");
  });
});

describe("updateImportantDate", () => {
  it("updates only the id in the session org and the rendered event, setting the scope's year", async () => {
    const result = await updateImportantDate("event-a", "date-1", form({ date: "2025-12-01" }));

    expect(result.success).toBe(true);
    const locked = lockedScope();
    expect(locked).toMatchObject({ orgId: "org-1", id: "date-1", lock: "no key update" });
    expect(locked.sql).toContain(EVENT_A_SCOPE);
    expect(locked.params).toEqual(["event-a", "org-1", "event-a"]);
    // The write itself is pinned to the locked row and the session org.
    const write = render(h.mockUpdateWhere.mock.calls[0]?.[0]);
    expect(write.sql).toBe('("important_dates"."id" = $1 and "important_dates"."org_id" = $2)');
    expect(write.params).toEqual(["date-1", "org-1"]);
    // The year comes from the scope, not the edited date.
    expect(h.mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ date: "2025-12-01", year: 2026 }));
    expect(h.mockSettingsDates).toHaveBeenCalledOnce();
  });

  it("updates only the annual year's rows that belong to no event", async () => {
    h.mockResolveRendered.mockResolvedValue(ANNUAL);

    await updateImportantDate("annual:2026", "date-1", form({ date: "2026-08-24" }));

    const locked = lockedScope();
    expect(locked.sql).toContain('("important_dates"."event_id" is null and "important_dates"."year" = $1)');
    expect(locked.sql).not.toContain("legacy_camp_year_details");
    expect(locked.params).toEqual([2026]);
    expect(locked.scopeEventId).toBeUndefined();
  });

  it("reaches a legacy NULL-event row only through the event's org-pinned camp-year provenance", async () => {
    await updateImportantDate("event-a", "legacy-date-2026", form());

    const locked = lockedScope();
    expect(locked.id).toBe("legacy-date-2026");
    expect(locked.sql).toContain(EVENT_A_SCOPE);
    expect(locked.params).toEqual(["event-a", "org-1", "event-a"]);
    // A NULL-event row has no event of its own; the lock checks the rendered event instead.
    expect(locked.scopeEventId).toBe("event-a");
  });

  it("binds a same-year event B's own id, so event A's legacy rows cannot match", async () => {
    h.mockResolveRendered.mockResolvedValue(eventScopeFixture({ id: "event-b", name: "Event B" }, 2026));
    h.mockLock.mockResolvedValue(undefined);

    const result = await updateImportantDate("event-b", "legacy-date-2026", form());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    const locked = lockedScope();
    expect(locked.sql).toContain("legacy_camp_year_details");
    expect(locked.params).toEqual(["event-b", "org-1", "event-b"]);
    expect(locked.params).not.toContain("event-a");
    expectNoWrites();
  });

  it("is NOT_FOUND when the id is outside the rendered scope", async () => {
    h.mockLock.mockResolvedValue(undefined);

    const result = await updateImportantDate("event-a", "date-of-event-b", form());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(h.mockSettingsDates).not.toHaveBeenCalled();
  });

  it("rejects moving an annual date out of the annual year", async () => {
    h.mockResolveRendered.mockResolvedValue(ANNUAL);

    const result = await updateImportantDate("annual:2026", "date-1", form({ date: "2027-02-01" }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expectNoWrites();
  });
});

describe("deleteImportantDate", () => {
  it("checks the rendered event when deleting through an event scope", async () => {
    await deleteImportantDate("event-a", "legacy-date-2026");

    expect(lockedScope()).toMatchObject({ id: "legacy-date-2026", lock: "update", scopeEventId: "event-a" });
  });

  it("deletes only the id in the session org and the rendered event", async () => {
    const result = await deleteImportantDate("event-a", "date-1");

    expect(result.success).toBe(true);
    const locked = lockedScope();
    expect(locked).toMatchObject({ orgId: "org-1", id: "date-1", lock: "update" });
    expect(locked.sql).toContain(EVENT_A_SCOPE);
    const write = render(h.mockDeleteWhere.mock.calls[0]?.[0]);
    expect(write.sql).toBe('("important_dates"."id" = $1 and "important_dates"."org_id" = $2)');
    expect(write.params).toEqual(["date-1", "org-1"]);
    expect(h.mockSettingsDates).toHaveBeenCalledOnce();
  });

  it("is NOT_FOUND when the id is outside the rendered scope", async () => {
    h.mockLock.mockResolvedValue(undefined);

    const result = await deleteImportantDate("event-a", "date-of-event-b");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(h.mockSettingsDates).not.toHaveBeenCalled();
  });
});

describe("archived events are read-only", () => {
  it.each([
    ["createImportantDate", () => createImportantDate("event-old", form({ date: "2024-08-25" }))],
    ["updateImportantDate", () => updateImportantDate("event-old", "date-1", form({ date: "2024-08-25" }))],
    ["deleteImportantDate", () => deleteImportantDate("event-old", "date-1")],
  ])("%s resolves with write access and refuses an archived event with no write", async (_name, run) => {
    h.mockResolveRendered.mockRejectedValue(new EventReadOnlyError());

    const result = await run();

    expect(result).toEqual({ success: false, error: EventReadOnlyError.MESSAGE, code: "EVENT_READ_ONLY" });
    // No access option: the resolver's default write access is what refuses the archived event.
    expect(h.mockResolveRendered).toHaveBeenCalledWith(expect.anything(), "event-old", "manage");
    expectNoWrites();
  });

  it.each([
    ["updateImportantDate", () => updateImportantDate("event-a", "date-1", form())],
    ["deleteImportantDate", () => deleteImportantDate("event-a", "date-1")],
  ])("%s refuses, with no write, an event archived after the scope check (in-tx check)", async (_name, run) => {
    // The token still resolved, but the row's event is archived by the time its lock is taken.
    h.mockLock.mockRejectedValue(new EventReadOnlyError("event-a"));

    const result = await run();

    expect(result).toEqual({ success: false, error: EventReadOnlyError.MESSAGE, code: "EVENT_READ_ONLY" });
    expectNoWrites();
  });
});

describe("regenerateCalendarFeed", () => {
  it("regenerates the org-wide feed token without resolving an event scope", async () => {
    const result = await regenerateCalendarFeed();

    expect(result.success).toBe(true);
    expect(h.mockRegenerate).toHaveBeenCalledWith("org-1");
    expect(h.mockResolveRendered).not.toHaveBeenCalled();
    expect(h.mockSettingsDates).toHaveBeenCalledOnce();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValue(new ForbiddenError());

    const result = await regenerateCalendarFeed();

    expect(result.success).toBe(false);
    expect(h.mockRegenerate).not.toHaveBeenCalled();
  });
});
