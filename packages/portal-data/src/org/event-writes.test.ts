import {
  ConflictError,
  EventReadOnlyError,
  NotFoundError,
  ValidationError,
} from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { selectRows, inserts, updates, insertResult, updateResult, insertError } = vi.hoisted(() => {
  const state = {
    selectRows: [] as unknown[],
    inserts: [] as { table: unknown; values: Record<string, unknown> }[],
    updates: [] as { set: Record<string, unknown>; where: unknown }[],
    insertResult: [] as unknown[],
    updateResult: [] as unknown[],
    insertError: { current: null as unknown },
  };
  return state;
});

const selectWhere = vi.hoisted(() => ({ current: null as unknown }));
/** Rows for the source-event lookup, which locks KEY SHARE rather than FOR UPDATE. */
const sourceLookup = vi.hoisted(() => ({ rows: [] as unknown[], where: null as unknown }));
/** The update path's id-ordered FOR UPDATE on the event and the source it names. */
const pairLock = vi.hoisted(() => ({
  rows: [] as unknown[],
  calls: [] as { where: unknown; orderBy: unknown; mode: string }[],
}));
/** The re-date's unlocked reads (current start, then the year it leaves) and its id-ordered locks. */
const redate = vi.hoisted(() => ({
  reads: [] as unknown[][],
  locks: [] as { where: unknown; mode: string }[],
}));
/** Rows the lifecycle-target read returns, one entry per read (unlocked, then under the event lock). */
const lifecycleTarget = vi.hoisted(() => ({ reads: [] as unknown[][] }));
const { transitionLifecycleYearEvent } = vi.hoisted(() => ({ transitionLifecycleYearEvent: vi.fn() }));
const { logInfo } = vi.hoisted(() => ({ logInfo: vi.fn() }));
const { linkYearDates, lockOrgYearOwnership } = vi.hoisted(() => ({
  linkYearDates: vi.fn(),
  lockOrgYearOwnership: vi.fn(),
}));

vi.mock("../dates/link-year-dates", () => ({ linkYearDates }));
vi.mock("../participation/org-lock", () => ({ lockOrgYearOwnership }));
vi.mock("../settings/camp-year-lifecycle", () => ({ transitionLifecycleYearEvent }));

vi.mock("@playa-os/db", () => ({ eventInYear: (year: number) => ({ op: "eventInYear", year }) }));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logInfo }));

vi.mock("@playa-os/db/schema", () => ({
  events: { __table: "events", orgId: "events.orgId", id: "events.id", status: "events.status" },
  eventMigrationMappings: { __table: "event_migration_mappings" },
}));

vi.mock("drizzle-orm", () => ({
  and: (...a: unknown[]) => ({ op: "and", a }),
  eq: (...a: unknown[]) => ({ op: "eq", a }),
  inArray: (...a: unknown[]) => ({ op: "inArray", a }),
  ne: (...a: unknown[]) => ({ op: "ne", a }),
  asc: (...a: unknown[]) => ({ op: "asc", a }),
  sql: (...a: unknown[]) => ({ op: "sql", a }),
}));

vi.mock("@playa-os/db/client", () => {
  // Drizzle chains resolve to plain row arrays (postgres-js shape), never `{ rows }`.
  const tx = {
    select: () => ({
      from: (table: { __table?: string }) => ({
        where: (where: unknown) => ({
          limit: () => ({
            // biome-ignore lint/suspicious/noThenProperty: an awaited Drizzle chain without FOR is a thenable.
            then: (resolve: (rows: unknown[]) => unknown) =>
              resolve(
                table.__table === "event_migration_mappings"
                  ? (lifecycleTarget.reads.shift() ?? [])
                  : (redate.reads.shift() ?? []),
              ),
            for: async (mode: string) => {
              if (mode === "key share") {
                sourceLookup.where = where;
                return sourceLookup.rows;
              }
              selectWhere.current = where;
              return selectRows;
            },
          }),
          for: async (mode: string) => {
            redate.locks.push({ where, mode });
            return [];
          },
          orderBy: (orderBy: unknown) => ({
            for: async (mode: string) => {
              pairLock.calls.push({ where, orderBy, mode });
              return pairLock.rows;
            },
          }),
        }),
      }),
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        inserts.push({ table, values });
        return {
          returning: async () => {
            if (insertError.current) throw insertError.current;
            return insertResult;
          },
        };
      },
    }),
    update: () => ({
      set: (set: Record<string, unknown>) => ({
        where: (where: unknown) => {
          updates.push({ set, where });
          return { returning: async () => updateResult };
        },
      }),
    }),
  };
  return {
    dbAdmin: { select: tx.select, transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)) },
  };
});

import { DrizzleQueryError } from "drizzle-orm/errors";

import { archiveOrgEvent, createOrgEvent, publishOrgEvent, updateOrgEvent } from "./event-writes";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ORG_EVENT = "99999999-9999-4999-8999-999999999999";
/** Has hex letters, so its uppercase form is a distinct string for the same UUID. */
const SOURCE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const ACTOR = "33333333-3333-4333-8333-333333333333";
const ctx = { orgId: ORG_ID, actorProfileId: ACTOR };

function eventRow(overrides: Record<string, unknown> = {}) {
  return {
    id: EVENT_ID,
    orgId: ORG_ID,
    slug: "love-burn-2027",
    name: "Love Burn 2027",
    description: null,
    location: null,
    status: "draft",
    startDate: null,
    endDate: null,
    timezone: null,
    registrationMode: "open",
    registrationOpensAt: null,
    registrationClosesAt: null,
    capacity: null,
    preset: null,
    featureOverrides: {},
    referenceSource: null,
    referenceId: null,
    sourceEventId: null,
    createdAt: "2026-11-01 00:00:00+00",
    updatedAt: "2026-11-01 00:00:00+00",
    publishedAt: null,
    archivedAt: null,
    ...overrides,
  };
}

const dated = { startDate: "2027-02-12", endDate: "2027-02-16", timezone: "America/New_York" };

/** The one structured write-log line: ids, action and field names, never values. */
function expectWriteLogged(action: string, eventId: string, changedFields: string[]) {
  expect(logInfo).toHaveBeenCalledTimes(1);
  expect(logInfo).toHaveBeenCalledWith(`Event ${action}`, {
    action: `events.${action}`,
    extra: { orgId: ORG_ID, eventId, actorProfileId: ACTOR, changedFields },
  });
}

beforeEach(() => {
  redate.reads.length = 0;
  redate.locks.length = 0;
  selectRows.length = 0;
  inserts.length = 0;
  updates.length = 0;
  insertResult.length = 0;
  updateResult.length = 0;
  insertError.current = null;
  selectWhere.current = null;
  sourceLookup.rows = [];
  sourceLookup.where = null;
  pairLock.rows = [];
  pairLock.calls = [];
  logInfo.mockReset();
  linkYearDates.mockReset().mockImplementation(async (_tx: unknown, _org: string, year: number) => ({
    year,
    eventId: null,
    linked: 0,
  }));
  lockOrgYearOwnership.mockReset().mockResolvedValue(undefined);
  lifecycleTarget.reads.length = 0;
  transitionLifecycleYearEvent
    .mockReset()
    .mockImplementation(
      async (_org: string, _year: number, _event: string, transition: (tx: unknown) => Promise<unknown>) => {
        const { dbAdmin } = await import("@playa-os/db/client");
        return { value: await dbAdmin.transaction(transition as never) };
      },
    );
});

const linkLog = (linked: number, year: number, eventId = EVENT_ID) => [
  "Important dates linked to event",
  {
    action: "events.link_year_dates",
    extra: { orgId: ORG_ID, eventId, actorProfileId: ACTOR, year, linked },
  },
];

const OTHER_EVENT = "99999999-9999-4999-8999-999999999999";

describe("linking a year's unlinked dates to a new owner event (playa-0i3qp.11.81)", () => {
  it("links on create, on the event's transaction, and logs the count after commit", async () => {
    // Arrange
    insertResult.push(eventRow(dated));
    linkYearDates.mockResolvedValue({ year: 2027, eventId: EVENT_ID, linked: 3 });

    // Act
    await createOrgEvent(ctx, { slug: "love-burn-2027", name: "Love Burn 2027", ...dated });

    // Assert
    expect(lockOrgYearOwnership).toHaveBeenCalledWith(expect.anything(), ORG_ID);
    expect(lockOrgYearOwnership.mock.invocationCallOrder[0]).toBeLessThan(
      linkYearDates.mock.invocationCallOrder[0] ?? 0,
    );
    expect(linkYearDates).toHaveBeenCalledWith(expect.anything(), ORG_ID, 2027);
    expect(logInfo).toHaveBeenCalledWith(...linkLog(3, 2027));
  });

  it("links when a draft's start moves into a new year", async () => {
    // Arrange
    selectRows.push(eventRow());
    updateResult.push(eventRow(dated));
    linkYearDates.mockResolvedValue({ year: 2027, eventId: EVENT_ID, linked: 2 });

    // Act
    await updateOrgEvent(ctx, EVENT_ID, dated);

    // Assert
    expect(lockOrgYearOwnership).toHaveBeenCalledWith(expect.anything(), ORG_ID);
    expect(linkYearDates).toHaveBeenCalledWith(expect.anything(), ORG_ID, 2027);
    expect(logInfo).toHaveBeenCalledWith(...linkLog(2, 2027));
  });

  it("links the year the start left too, logging the other event that now owns it", async () => {
    selectRows.push(eventRow({ ...dated, startDate: "2026-02-12", endDate: "2026-02-15" }));
    updateResult.push(eventRow(dated));
    linkYearDates
      .mockResolvedValueOnce({ year: 2027, eventId: EVENT_ID, linked: 0 })
      .mockResolvedValueOnce({ year: 2026, eventId: OTHER_EVENT, linked: 4 });

    await updateOrgEvent(ctx, EVENT_ID, dated);

    expect(linkYearDates.mock.calls.map((call) => call[2])).toEqual([2027, 2026]);
    expect(logInfo).toHaveBeenCalledWith(...linkLog(4, 2026, OTHER_EVENT));
    expect(logInfo).not.toHaveBeenCalledWith(...linkLog(0, 2027));
  });

  it("locks the event and the year's other owner in ascending id order before any update", async () => {
    // E2 sorts before E, so a source-only edit of E naming E2 and this re-date both lock E2 first.
    const lowerOwner = "12121212-1212-4212-8212-121212121212";
    redate.reads.push([{ startDate: "2026-02-12" }], [{ id: lowerOwner }]);
    selectRows.push(eventRow({ ...dated, startDate: "2026-02-12", endDate: "2026-02-15" }));
    updateResult.push(eventRow(dated));
    linkYearDates.mockResolvedValue({ year: 2027, eventId: EVENT_ID, linked: 0 });

    await updateOrgEvent(ctx, EVENT_ID, dated);

    expect(redate.locks.map((lock) => lock.mode)).toEqual(["share", "update"]);
    expect(JSON.stringify(redate.locks[0]?.where)).toContain(lowerOwner);
    expect(JSON.stringify(redate.locks[1]?.where)).toContain(EVENT_ID);
  });

  it("locks a mixed-case source in uuid order, not JavaScript string order (Copilot 4532416925)", async () => {
    // "BBBB…" sorts before "aaaa…" as a plain string; PostgreSQL orders the uuid a before b.
    const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab";
    const b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    redate.reads.push([{ startDate: "2027-02-12" }]);
    pairLock.rows = [eventRow({ id: a, ...dated }), eventRow({ id: b, slug: "source" })];
    updateResult.push(eventRow({ id: a, ...dated, startDate: "2027-02-13", sourceEventId: b }));

    await updateOrgEvent(ctx, a, { startDate: "2027-02-13", sourceEventId: b.toUpperCase() });

    expect(redate.locks.map((lock) => lock.mode)).toEqual(["update", "update"]);
    expect(JSON.stringify(redate.locks[0]?.where)).toContain(a);
    expect(JSON.stringify(redate.locks[1]?.where)).toContain(b);
  });

  it("does not take the old year's owner when that year still has several other events", async () => {
    redate.reads.push([{ startDate: "2026-02-12" }], [{ id: OTHER_EVENT }, { id: SOURCE_ID }]);
    selectRows.push(eventRow({ ...dated, startDate: "2026-02-12", endDate: "2026-02-15" }));
    updateResult.push(eventRow(dated));
    linkYearDates.mockResolvedValue({ year: 2027, eventId: EVENT_ID, linked: 0 });

    await updateOrgEvent(ctx, EVENT_ID, dated);

    expect(redate.locks.map((lock) => lock.mode)).toEqual(["update"]);
  });

  it("takes no org lock on an edit without a start date", async () => {
    selectRows.push(eventRow());
    updateResult.push(eventRow({ name: "Renamed" }));

    await updateOrgEvent(ctx, EVENT_ID, { name: "Renamed" });

    expect(lockOrgYearOwnership).not.toHaveBeenCalled();
    expect(linkYearDates).not.toHaveBeenCalled();
  });

  it("does not link on an edit that keeps the start year", async () => {
    selectRows.push(eventRow(dated));
    updateResult.push(eventRow({ ...dated, startDate: "2027-02-13" }));

    await updateOrgEvent(ctx, EVENT_ID, { startDate: "2027-02-13" });

    expect(linkYearDates).not.toHaveBeenCalled();
  });

  it("logs nothing extra when no date was linked", async () => {
    insertResult.push(eventRow());

    await createOrgEvent(ctx, { slug: "love-burn-2027", name: "Love Burn 2027" });

    expect(linkYearDates).not.toHaveBeenCalled();
    expectWriteLogged("create", EVENT_ID, ["slug", "name", "status"]);
  });
});

describe("createOrgEvent", () => {
  it("inserts only a draft event row scoped to the org, and logs the write without values", async () => {
    insertResult.push(eventRow());

    const created = await createOrgEvent(ctx, { slug: "love-burn-2027", name: "Love Burn 2027" });

    expect(created.id).toBe(EVENT_ID);
    const eventInsert = inserts.find((i) => (i.table as { __table: string }).__table === "events");
    expect(eventInsert?.values).toMatchObject({ orgId: ORG_ID, slug: "love-burn-2027", status: "draft" });
    // No participations and no profile_edit_logs row: the event row is the only insert.
    expect(inserts.map((i) => (i.table as { __table: string }).__table)).toEqual(["events"]);
    expectWriteLogged("create", EVENT_ID, ["slug", "name", "status"]);
    expect(JSON.stringify(logInfo.mock.calls)).not.toContain("Love Burn 2027");
  });

  it("ignores a status smuggled into the input and always creates a draft", async () => {
    insertResult.push(eventRow());
    await createOrgEvent(ctx, { slug: "x", name: "X", ...dated, status: "published" } as never);
    expect(inserts[0]?.values.status).toBe("draft");
  });

  it("maps a duplicate slug to a ConflictError", async () => {
    insertError.current = Object.assign(new Error("duplicate key value violates unique constraint"), {
      code: "23505",
    });

    const result = createOrgEvent(ctx, { slug: "love-burn-2027", name: "Love Burn 2027" });

    await expect(result).rejects.toBeInstanceOf(ConflictError);
    await expect(result).rejects.toThrow('"love-burn-2027" already exists');
    expect(logInfo).not.toHaveBeenCalled();
  });

  it("maps a duplicate slug wrapped by Drizzle (the real driver shape) to a ConflictError", async () => {
    const driverError = Object.assign(
      new Error('duplicate key value violates unique constraint "events_org_slug_key"'),
      {
        code: "23505",
      },
    );
    insertError.current = new DrizzleQueryError("insert into events", [], driverError);
    await expect(createOrgEvent(ctx, { slug: "love-burn-2027", name: "Love Burn 2027" })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("rejects a source event from another org as a field error, scoping the lookup by orgId", async () => {
    const result = createOrgEvent(ctx, { slug: "x", name: "X", sourceEventId: OTHER_ORG_EVENT });
    await expect(result).rejects.toBeInstanceOf(ValidationError);
    await expect(result).rejects.toMatchObject({ fields: { sourceEventId: expect.any(String) } });
    expect(JSON.stringify(sourceLookup.where)).toContain(ORG_ID);
    expect(inserts).toHaveLength(0);
  });

  it("accepts a source event of the same org", async () => {
    sourceLookup.rows = [{ id: OTHER_ORG_EVENT }];
    insertResult.push(eventRow({ sourceEventId: OTHER_ORG_EVENT }));
    await createOrgEvent(ctx, { slug: "x", name: "X", sourceEventId: OTHER_ORG_EVENT });
    expect(inserts[0]?.values.sourceEventId).toBe(OTHER_ORG_EVENT);
  });

  it("rejects a capacity beyond the int4 column as a field error, not a database failure", async () => {
    const result = createOrgEvent(ctx, { slug: "x", name: "X", capacity: 2_147_483_648 });
    await expect(result).rejects.toBeInstanceOf(ValidationError);
    await expect(result).rejects.toMatchObject({ fields: { capacity: expect.any(String) } });
    expect(inserts).toHaveLength(0);
  });

  it("rejects an invalid configuration with field errors before touching the database", async () => {
    const result = createOrgEvent(ctx, { slug: "Bad Slug", name: "" });
    await expect(result).rejects.toBeInstanceOf(ValidationError);
    await expect(result).rejects.toMatchObject({ fields: { slug: expect.any(String), name: expect.any(String) } });
    expect(inserts).toHaveLength(0);
  });
});

describe("publishOrgEvent", () => {
  it("requires dates and a timezone, as a ValidationError naming the fields", async () => {
    selectRows.push(eventRow());

    const result = publishOrgEvent(ctx, EVENT_ID);

    await expect(result).rejects.toBeInstanceOf(ValidationError);
    await expect(result).rejects.toThrow("Published events need dates and a timezone");
    await expect(result).rejects.toMatchObject({
      fields: { startDate: expect.any(String), endDate: expect.any(String), timezone: expect.any(String) },
    });
    expect(updates).toHaveLength(0);
  });

  it("publishes a dated draft, stamps publishedAt and logs the transition", async () => {
    selectRows.push(eventRow(dated));
    updateResult.push(eventRow({ ...dated, status: "published" }));

    const published = await publishOrgEvent(ctx, EVENT_ID);

    expect(published.status).toBe("published");
    expect(updates[0]?.set).toMatchObject({ status: "published", publishedAt: expect.anything() });
    expect(JSON.stringify(updates[0]?.where)).toContain(ORG_ID);
    expectWriteLogged("publish", EVENT_ID, ["status"]);
  });

  it("refuses to reopen an archived event", async () => {
    selectRows.push(eventRow({ ...dated, status: "archived" }));
    await expect(publishOrgEvent(ctx, EVENT_ID)).rejects.toBeInstanceOf(ConflictError);
    expect(updates).toHaveLength(0);
    expect(logInfo).not.toHaveBeenCalled();
  });

  it("treats another org's event id as not found, scoping the lookup by orgId", async () => {
    // The org-scoped query finds nothing for a foreign event.
    const result = publishOrgEvent(ctx, OTHER_ORG_EVENT);

    await expect(result).rejects.toBeInstanceOf(NotFoundError);
    expect(JSON.stringify(selectWhere.current)).toBe(
      JSON.stringify({
        op: "and",
        a: [
          { op: "eq", a: ["events.orgId", ORG_ID] },
          { op: "eq", a: ["events.id", OTHER_ORG_EVENT] },
        ],
      }),
    );
  });
});

describe("archiveOrgEvent", () => {
  it("archives a published event and stamps archivedAt", async () => {
    selectRows.push(eventRow({ ...dated, status: "published" }));
    updateResult.push(eventRow({ ...dated, status: "archived" }));

    await archiveOrgEvent(ctx, EVENT_ID);

    expect(updates[0]?.set).toMatchObject({ status: "archived", archivedAt: expect.anything() });
    expectWriteLogged("archive", EVENT_ID, ["status"]);
  });

  it("is a no-op on an already archived event", async () => {
    const row = eventRow({ status: "archived" });
    selectRows.push(row);
    await expect(archiveOrgEvent(ctx, EVENT_ID)).resolves.toBe(row);
    expect(updates).toHaveLength(0);
    expect(logInfo).not.toHaveBeenCalled();
  });
});

describe("an event a lifecycle-owned camp-year mapping targets (playa-0i3qp.11.5.6)", () => {
  const TARGET_YEAR = [{ year: "2061" }];

  it("publishes an ordinary event on the one-row path, re-checking the target under the event lock", async () => {
    selectRows.push(eventRow(dated));
    updateResult.push(eventRow({ ...dated, status: "published" }));

    await publishOrgEvent(ctx, EVENT_ID);

    expect(transitionLifecycleYearEvent).not.toHaveBeenCalled();
    // Both reads were consumed: the unlocked one, then the re-read inside the transaction.
    expect(updates).toHaveLength(1);
  });

  it("routes a lifecycle target through the lifecycle, which re-syncs the year's mapping", async () => {
    lifecycleTarget.reads.push(TARGET_YEAR);
    selectRows.push(eventRow(dated));
    updateResult.push(eventRow({ ...dated, status: "published" }));

    const published = await publishOrgEvent(ctx, EVENT_ID);

    expect(published.status).toBe("published");
    expect(transitionLifecycleYearEvent).toHaveBeenCalledWith(ORG_ID, 2061, EVENT_ID, expect.any(Function), {
      archives: false,
      importRefusal: expect.any(Function),
    });
    expectWriteLogged("publish", EVENT_ID, ["status"]);
  });

  it("reruns on the lifecycle path when the event became a target after the unlocked read", async () => {
    // Unlocked read: not a target. Re-read under the event lock: now a target. Rerun's read: a target.
    lifecycleTarget.reads.push([], TARGET_YEAR, TARGET_YEAR);
    selectRows.push(eventRow({ ...dated, status: "published" }));
    updateResult.push(eventRow({ ...dated, status: "archived" }));

    await archiveOrgEvent(ctx, EVENT_ID);

    expect(transitionLifecycleYearEvent).toHaveBeenCalledTimes(1);
    // An archive asks the lifecycle to refuse an imported year, as a ConflictError (playa-0i3qp.11.5.13).
    const options = transitionLifecycleYearEvent.mock.calls[0]?.[4];
    expect(options?.archives).toBe(true);
    expect(options?.importRefusal("refused")).toBeInstanceOf(ConflictError);
    // The one-row attempt wrote, then rolled back; the lifecycle attempt wrote again.
    expect(updates).toHaveLength(2);
    expect(logInfo).toHaveBeenCalledTimes(1);
  });

  it("reruns on the one-row path when the lifecycle no longer maps the event", async () => {
    lifecycleTarget.reads.push(TARGET_YEAR, [], []);
    transitionLifecycleYearEvent.mockResolvedValueOnce(null);
    selectRows.push(eventRow(dated));
    updateResult.push(eventRow({ ...dated, status: "published" }));

    await expect(publishOrgEvent(ctx, EVENT_ID)).resolves.toMatchObject({ status: "published" });
    expect(transitionLifecycleYearEvent).toHaveBeenCalledTimes(1);
    expect(updates).toHaveLength(1);
  });

  it("is a conflict when the target changes on both attempts", async () => {
    lifecycleTarget.reads.push([], TARGET_YEAR, TARGET_YEAR);
    transitionLifecycleYearEvent.mockResolvedValueOnce(null);
    selectRows.push(eventRow(dated));
    updateResult.push(eventRow({ ...dated, status: "published" }));

    await expect(publishOrgEvent(ctx, EVENT_ID)).rejects.toBeInstanceOf(ConflictError);
    expect(logInfo).not.toHaveBeenCalled();
  });
});

describe("malformed event ids", () => {
  it.each([
    ["updateOrgEvent", () => updateOrgEvent(ctx, "not-a-uuid", { name: "X" })],
    ["updateOrgEvent with a source", () => updateOrgEvent(ctx, "not-a-uuid", { sourceEventId: SOURCE_ID })],
    ["publishOrgEvent", () => publishOrgEvent(ctx, "not-a-uuid")],
    ["archiveOrgEvent", () => archiveOrgEvent(ctx, "not-a-uuid")],
  ])("%s treats a non-UUID event id as not found without querying", async (_name, write) => {
    await expect(write()).rejects.toBeInstanceOf(NotFoundError);
    expect(selectWhere.current).toBeNull();
    expect(pairLock.calls).toHaveLength(0);
    expect(updates).toHaveLength(0);
  });
});

describe("updateOrgEvent", () => {
  it("edits a draft, validates the merged row and logs only the changed field names", async () => {
    selectRows.push(eventRow());
    updateResult.push(eventRow({ name: "Love Burn", location: "Miami" }));

    await updateOrgEvent(ctx, EVENT_ID, { name: "Love Burn", location: "Miami", ...dated });

    expect(updates[0]?.set).toEqual({
      name: "Love Burn",
      location: "Miami",
      ...dated,
      updatedAt: expect.anything(),
    });
    expectWriteLogged("update", EVENT_ID, ["name", "location", "startDate", "endDate", "timezone"]);
    expect(JSON.stringify(logInfo.mock.calls)).not.toContain("Miami");
  });

  it("keeps stored values for keys a patch sends as undefined, and still clears explicit nulls", async () => {
    selectRows.push(eventRow({ registrationMode: "invite_only", capacity: 40, location: "Miami" }));
    updateResult.push(eventRow({ registrationMode: "invite_only", capacity: 40, name: "Renamed" }));

    await updateOrgEvent(ctx, EVENT_ID, {
      name: "Renamed",
      registrationMode: undefined,
      capacity: undefined,
      location: null,
    });

    // registrationMode and capacity keep their stored values instead of the creation defaults.
    expect(updates[0]?.set).toEqual({ name: "Renamed", location: null, updatedAt: expect.anything() });
    expectWriteLogged("update", EVENT_ID, ["name", "location"]);
  });

  it("rejects a slug change once the event is published", async () => {
    selectRows.push(eventRow({ ...dated, status: "published" }));

    const result = updateOrgEvent(ctx, EVENT_ID, { slug: "love-burn-renamed" });

    await expect(result).rejects.toBeInstanceOf(ValidationError);
    await expect(result).rejects.toMatchObject({ fields: { slug: expect.any(String) } });
    expect(updates).toHaveLength(0);
  });

  it("rejects a date or timezone change once the event is published", async () => {
    selectRows.push(eventRow({ ...dated, status: "published" }));
    const result = updateOrgEvent(ctx, EVENT_ID, { timezone: "America/Chicago", endDate: "2027-02-17" });
    await expect(result).rejects.toMatchObject({
      fields: { timezone: expect.any(String), endDate: expect.any(String) },
    });
  });

  it("allows other edits on a published event", async () => {
    selectRows.push(eventRow({ ...dated, status: "published" }));
    updateResult.push(eventRow({ ...dated, status: "published", capacity: 40 }));
    await updateOrgEvent(ctx, EVENT_ID, { capacity: 40 });
    expect(updates[0]?.set).toEqual({ capacity: 40, updatedAt: expect.anything() });
  });

  it("sets only the changed columns, so a name edit never names the dates the bike-rental guard watches", async () => {
    selectRows.push(eventRow({ ...dated, status: "published" }));
    updateResult.push(eventRow({ ...dated, status: "published", name: "Renamed" }));
    await updateOrgEvent(ctx, EVENT_ID, { name: "Renamed" });
    expect(updates[0]?.set).toEqual({ name: "Renamed", updatedAt: expect.anything() });
  });

  it("allows edits to a published event whose stored timezone is a zone alias", async () => {
    // Intl canonicalizes Asia/Kolkata to Asia/Calcutta, so a raw comparison would see a timezone change.
    selectRows.push(eventRow({ ...dated, timezone: "Asia/Kolkata", status: "published" }));
    updateResult.push(eventRow({ ...dated, timezone: "Asia/Kolkata", status: "published", name: "Renamed" }));
    await expect(updateOrgEvent(ctx, EVENT_ID, { name: "Renamed" })).resolves.toBeDefined();
    expectWriteLogged("update", EVENT_ID, ["name"]);
  });

  it("rejects making an event its own source", async () => {
    selectRows.push(eventRow());
    const result = updateOrgEvent(ctx, EVENT_ID, { sourceEventId: EVENT_ID });
    await expect(result).rejects.toMatchObject({ fields: { sourceEventId: expect.any(String) } });
    expect(updates).toHaveLength(0);
  });

  it("rejects its own id in another case as a self-reference", async () => {
    const upperId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    selectRows.push(eventRow({ id: upperId }));
    const result = updateOrgEvent(ctx, upperId, { sourceEventId: upperId.toUpperCase() });
    await expect(result).rejects.toMatchObject({ fields: { sourceEventId: "Choose a different event" } });
    expect(updates).toHaveLength(0);
  });

  it("rejects a source event from another org on update", async () => {
    // The org-scoped lock returns only the target: the foreign source is invisible.
    pairLock.rows = [eventRow()];
    const result = updateOrgEvent(ctx, EVENT_ID, { sourceEventId: OTHER_ORG_EVENT });
    await expect(result).rejects.toMatchObject({ fields: { sourceEventId: "Choose an event from this organization" } });
    expect(JSON.stringify(pairLock.calls[0]?.where)).toContain(ORG_ID);
    expect(updates).toHaveLength(0);
  });

  it("locks the event and its new source FOR UPDATE in one statement ordered by id", async () => {
    // Postgres locks rows in the ORDER BY order, so A->B and B->A edits take the same order
    // and the FK's KEY SHARE on the source finds a lock this transaction already holds.
    pairLock.rows = [eventRow(), eventRow({ id: SOURCE_ID, slug: "source" })];
    updateResult.push(eventRow({ sourceEventId: SOURCE_ID }));

    await updateOrgEvent(ctx, EVENT_ID, { sourceEventId: SOURCE_ID.toUpperCase() });

    expect(pairLock.calls).toEqual([
      {
        where: {
          op: "and",
          a: [
            { op: "eq", a: ["events.orgId", ORG_ID] },
            { op: "inArray", a: ["events.id", [EVENT_ID, SOURCE_ID.toUpperCase()]] },
          ],
        },
        orderBy: { op: "asc", a: ["events.id"] },
        mode: "update",
      },
    ]);
    // No second lock on either row: neither the single-row FOR UPDATE nor a KEY SHARE lookup.
    expect(selectWhere.current).toBeNull();
    expect(sourceLookup.where).toBeNull();
    // The stored reference is the canonical lowercase UUID.
    expect(updates[0]?.set).toEqual({ sourceEventId: SOURCE_ID, updatedAt: expect.anything() });
  });

  it.each([["not-a-uuid"], [42]])(
    "rejects a non-UUID source %j as a field error before any lock query",
    async (bad) => {
      const result = updateOrgEvent(ctx, EVENT_ID, { sourceEventId: bad } as never);
      await expect(result).rejects.toBeInstanceOf(ValidationError);
      await expect(result).rejects.toMatchObject({ fields: { sourceEventId: expect.any(String) } });
      expect(pairLock.calls).toHaveLength(0);
      expect(selectWhere.current).toBeNull();
      expect(updates).toHaveLength(0);
    },
  );

  it("maps a deadlock that still escapes to a retryable ConflictError", async () => {
    const driverError = Object.assign(new Error("deadlock detected"), { code: "40P01" });
    const { dbAdmin } = await import("@playa-os/db/client");
    vi.mocked(dbAdmin.transaction).mockRejectedValueOnce(new DrizzleQueryError("update events", [], driverError));
    const result = updateOrgEvent(ctx, EVENT_ID, { sourceEventId: SOURCE_ID });
    await expect(result).rejects.toBeInstanceOf(ConflictError);
    await expect(result).rejects.toThrow("Try again");
  });

  it("rejects any update to an archived event", async () => {
    selectRows.push(eventRow({ ...dated, status: "archived" }));
    const result = updateOrgEvent(ctx, EVENT_ID, { name: "Renamed" });
    await expect(result).rejects.toBeInstanceOf(EventReadOnlyError);
    await expect(result).rejects.toMatchObject({ code: "EVENT_READ_ONLY", message: EventReadOnlyError.MESSAGE });
    expect(updates).toHaveLength(0);
  });

  it("cannot change status through a patch", async () => {
    selectRows.push(eventRow());
    updateResult.push(eventRow());
    await updateOrgEvent(ctx, EVENT_ID, { name: "Renamed", status: "published" } as never);
    expect(updates[0]?.set).toEqual({ name: "Renamed", updatedAt: expect.anything() });
  });

  it("revalidates a stored registration window returned in Postgres text format", async () => {
    selectRows.push(
      eventRow({ registrationOpensAt: "2027-01-01 08:00:00+00", registrationClosesAt: "2027-02-01 08:00:00+00" }),
    );
    updateResult.push(eventRow({ name: "Renamed" }));
    await expect(updateOrgEvent(ctx, EVENT_ID, { name: "Renamed" })).resolves.toBeDefined();
    expectWriteLogged("update", EVENT_ID, ["name"]);
  });

  it("maps a duplicate slug on a draft rename to a ConflictError", async () => {
    selectRows.push(eventRow());
    const err = Object.assign(new Error("duplicate key"), { code: "23505" });
    const { dbAdmin } = await import("@playa-os/db/client");
    vi.mocked(dbAdmin.transaction).mockRejectedValueOnce(err);
    await expect(updateOrgEvent(ctx, EVENT_ID, { slug: "taken" })).rejects.toBeInstanceOf(ConflictError);
  });

  it("treats another org's event id as not found", async () => {
    await expect(updateOrgEvent(ctx, OTHER_ORG_EVENT, { name: "X" })).rejects.toBeInstanceOf(NotFoundError);
    expect(JSON.stringify(selectWhere.current)).toContain(ORG_ID);
  });
});
