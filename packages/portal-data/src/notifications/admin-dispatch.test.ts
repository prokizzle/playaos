import { InvalidNotificationRecipientError } from "@playa-os/db";
import { NotFoundError } from "@playa-os/portal-infra/errors";
import { pushQueuePayloadSchema } from "@playa-os/queue";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  enqueue: vi.fn(),
  findMany: vi.fn(),
  listNotifications: vi.fn(),
  insertValues: vi.fn(),
  selects: [] as unknown[][],
  conditions: [] as unknown[],
  joins: [] as unknown[],
}));

vi.mock("@playa-os/queue", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/queue")>("@playa-os/queue")),
  enqueue: mocks.enqueue,
}));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  listNotifications: mocks.listNotifications,
}));
vi.mock("@playa-os/db/client", () => {
  // Each select() resolves the next queued row set; joins and wheres are captured for SQL checks.
  const select = () => {
    const rows = mocks.selects.shift() ?? [];
    const chain = {
      from: () => chain,
      innerJoin: (_table: unknown, condition: unknown) => {
        mocks.joins.push(condition);
        return chain;
      },
      where: (condition: unknown) => {
        mocks.conditions.push(condition);
        return Object.assign(Promise.resolve(rows), { limit: () => Promise.resolve(rows) });
      },
    };
    return chain;
  };
  return {
    dbAdmin: {
      select,
      query: { profiles: { findMany: mocks.findMany } },
      insert: () => ({ values: (row: unknown) => mocks.insertValues(row) ?? Promise.resolve() }),
    },
  };
});

import { adminPushHistory, dispatchAdminPush, EVENT_RECIPIENT_MESSAGE } from "./admin-dispatch";

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT = "22222222-2222-4222-8222-222222222222";
const SIBLING = "33333333-3333-4333-8333-333333333333";
const ACTOR = "44444444-4444-4444-8444-444444444444";
const ADA = "55555555-5555-4555-8555-555555555555";
const BO = "66666666-6666-4666-8666-666666666666";
const dialect = new PgDialect();
const compile = (condition: unknown) => dialect.sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);
const push = { orgId: ORG, actorProfileId: ACTOR, title: "Gate opens", body: "Bring your pass" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.selects.length = 0;
  mocks.conditions.length = 0;
  mocks.joins.length = 0;
  mocks.enqueue.mockResolvedValue(undefined);
  mocks.insertValues.mockResolvedValue(undefined);
});

describe("dispatchAdminPush with an event (playa-0i3qp.11.4.10)", () => {
  it("pushes to the event's member-visible participants only, naming them and never a role", async () => {
    mocks.selects.push([{ id: EVENT }], [{ id: ADA }, { id: BO }]);

    const result = await dispatchAdminPush({ ...push, eventId: EVENT });

    expect(result).toEqual({ queued: true, recipientCount: 2 });
    const [queue, payload] = mocks.enqueue.mock.calls[0] ?? [];
    expect(queue).toBe("push");
    expect(payload).toMatchObject({ orgId: ORG, userIds: [ADA, BO], eventId: EVENT });
    expect(payload).not.toHaveProperty("role");
    expect(pushQueuePayloadSchema.safeParse(payload).success).toBe(true);
    // The participation join is held to this event and the org, so a same-year sibling never counts.
    const join = compile(mocks.joins[0]);
    expect(join.params).toEqual(expect.arrayContaining([ORG, EVENT, "confirmed"]));
    expect(join.params).not.toContain(SIBLING);
    expect(mocks.findMany).not.toHaveBeenCalled();
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: [ADA, BO], data: expect.objectContaining({ eventId: EVENT }) }),
    );
  });

  it("refuses an event outside the org as NotFound, queueing nothing", async () => {
    mocks.selects.push([]);

    await expect(dispatchAdminPush({ ...push, eventId: EVENT })).rejects.toBeInstanceOf(NotFoundError);
    expect(compile(mocks.conditions[0]).params).toEqual(expect.arrayContaining([EVENT, ORG]));
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("refuses a named recipient who does not take part in the event", async () => {
    mocks.selects.push([{ id: EVENT }], [{ id: ADA }]);

    const refused = dispatchAdminPush({ ...push, eventId: EVENT, userIds: [ADA, BO] });
    await expect(refused).rejects.toBeInstanceOf(InvalidNotificationRecipientError);
    await expect(refused).rejects.toThrow(EVENT_RECIPIENT_MESSAGE);
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("keeps the audience on named recipients, so an admin push never reaches a plain participant", async () => {
    // BO takes part in the event but is not an admin, so only ADA matches the AND-ed filter.
    mocks.selects.push([{ id: EVENT }], [{ id: ADA }]);

    await expect(
      dispatchAdminPush({ ...push, eventId: EVENT, audience: "admin", userIds: [ADA, BO] }),
    ).rejects.toBeInstanceOf(InvalidNotificationRecipientError);
    const where = compile(mocks.conditions[1]);
    expect(where.params).toEqual(expect.arrayContaining([ORG, ADA, BO, "admin", "super_admin"]));
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(mocks.insertValues).not.toHaveBeenCalled();
  });

  it("queues nothing when no participant matches", async () => {
    mocks.selects.push([{ id: EVENT }], []);

    expect(await dispatchAdminPush({ ...push, eventId: EVENT, audience: "admin" })).toEqual({
      queued: true,
      recipientCount: 0,
    });
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });
});

describe("dispatchAdminPush without an event", () => {
  it("keeps the org-wide role audience", async () => {
    mocks.findMany.mockResolvedValue([{ id: ADA }]);

    await dispatchAdminPush({ ...push, audience: "admin" });

    const [, payload] = mocks.enqueue.mock.calls[0] ?? [];
    expect(payload).toMatchObject({ userIds: [ADA], data: { audience: "admin", sent_by: ACTOR } });
    expect(payload).not.toHaveProperty("eventId");
    expect(payload.data).not.toHaveProperty("eventId");
    const where = compile(mocks.findMany.mock.calls[0]?.[0]?.where);
    expect(where.params).toEqual(expect.arrayContaining([ORG, "admin", "super_admin"]));
    expect(mocks.joins).toEqual([]);
  });
});

describe("dispatchAdminPush data", () => {
  it("drops a caller's data.eventId, so only the top-level eventId scopes and labels a push", async () => {
    mocks.findMany.mockResolvedValue([{ id: ADA }]);

    await dispatchAdminPush({ ...push, data: { eventId: SIBLING, screen: "gate" } });

    const [, payload] = mocks.enqueue.mock.calls[0] ?? [];
    expect(payload).not.toHaveProperty("eventId");
    expect(payload.data).toEqual({ screen: "gate", audience: "all", sent_by: ACTOR });
    expect(mocks.insertValues.mock.calls[0]?.[0].data).not.toHaveProperty("eventId");
    expect(pushQueuePayloadSchema.safeParse(payload).success).toBe(true);
  });

  it("labels an event push with the top-level eventId, not the caller's data", async () => {
    mocks.selects.push([{ id: EVENT }], [{ id: ADA }]);

    await dispatchAdminPush({ ...push, eventId: EVENT, data: { eventId: SIBLING } });

    const [, payload] = mocks.enqueue.mock.calls[0] ?? [];
    expect(payload).toMatchObject({ eventId: EVENT, data: { eventId: EVENT } });
  });
});

describe("dispatchAdminPush recipient errors", () => {
  it("keeps the org-membership message for an org-wide push", async () => {
    mocks.findMany.mockResolvedValue([{ id: ADA }]);

    const refused = dispatchAdminPush({ ...push, userIds: [ADA, BO] });
    await expect(refused).rejects.toThrow("One or more recipients do not belong to this org");
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });
});

describe("adminPushHistory", () => {
  it("filters the list and the total to one event's pushes", async () => {
    mocks.listNotifications.mockResolvedValue([]);
    mocks.selects.push([{ total: 3 }]);

    expect(await adminPushHistory(ORG, { limit: 10, eventId: EVENT })).toEqual({ notifications: [], total: 3 });
    expect(mocks.listNotifications).toHaveBeenCalledWith(ORG, { limit: 10, eventId: EVENT });
    const total = compile(mocks.conditions[0]);
    expect(total.sql).toContain("->>'eventId'");
    expect(total.params).toEqual(expect.arrayContaining([ORG, EVENT]));
  });

  it("counts the whole camp without an event", async () => {
    mocks.listNotifications.mockResolvedValue([]);
    mocks.selects.push([{ total: 7 }]);

    expect(await adminPushHistory(ORG, {})).toEqual({ notifications: [], total: 7 });
    expect(compile(mocks.conditions[0]).sql).not.toContain("eventId");
  });
});
