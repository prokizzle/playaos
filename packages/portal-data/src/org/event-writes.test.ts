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
const { logInfo } = vi.hoisted(() => ({ logInfo: vi.fn() }));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logInfo }));

vi.mock("@playa-os/db/schema", () => ({
  events: { __table: "events", orgId: "events.orgId", id: "events.id", status: "events.status" },
}));

vi.mock("drizzle-orm", () => ({
  and: (...a: unknown[]) => ({ op: "and", a }),
  eq: (...a: unknown[]) => ({ op: "eq", a }),
  inArray: (...a: unknown[]) => ({ op: "inArray", a }),
  asc: (...a: unknown[]) => ({ op: "asc", a }),
  sql: (...a: unknown[]) => ({ op: "sql", a }),
}));

vi.mock("@playa-os/db/client", () => {
  // Drizzle chains resolve to plain row arrays (postgres-js shape), never `{ rows }`.
  const tx = {
    select: () => ({
      from: () => ({
        where: (where: unknown) => ({
          limit: () => ({
            for: async (mode: string) => {
              if (mode === "key share") {
                sourceLookup.where = where;
                return sourceLookup.rows;
              }
              selectWhere.current = where;
              return selectRows;
            },
          }),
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
  return { dbAdmin: { transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)) } };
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
