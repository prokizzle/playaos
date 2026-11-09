import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  rows: [] as unknown[],
  existingApps: [] as { id: string; userId: string; eventId?: string | null }[],
  eventsWritable: vi.fn(),
  order: [] as string[],
  write: vi.fn(),
  updated: [] as unknown[],
  insert: vi.fn(),
  appUpdate: vi.fn(),
  conflictOptions: [] as unknown[],
  annualSeatEvent: null as string | null,
  seats: vi.fn(),
  eventsLockOptions: [] as unknown[],
}));
vi.mock("@playa-os/db/client", () => {
  return {
    dbAdmin: {
      select: () => ({ from: () => ({ where: async () => m.rows }) }),
      transaction: (run: (tx: unknown) => unknown) =>
        run({
          select: () => ({
            from: () => ({
              where: () => ({
                // The profiles, one statement in id order, FOR UPDATE (playa-0i3qp.11.5.3).
                orderBy: () => ({
                  for: async (mode: string) => {
                    m.order.push(`profiles-locked:${mode}`);
                    return [];
                  },
                }),
                for: async () => {
                  m.order.push("applications-locked");
                  return m.existingApps;
                },
              }),
            }),
          }),
          insert: (table: unknown) => ({
            values: (values: unknown) => {
              m.insert(table, values);
              return {
                onConflictDoUpdate: async (options: unknown) => {
                  m.conflictOptions.push(options);
                  m.order.push("application-approved");
                },
              };
            },
          }),
          update: (table: { status?: string }) => ({
            set: (values: unknown) => ({
              where: (...where: unknown[]) => {
                if (table.status === "status") {
                  return {
                    returning: async () => {
                      m.order.push("profile-active");
                      return m.updated;
                    },
                  };
                }
                m.appUpdate(values, where);
                m.order.push("application-approved");
                return Promise.resolve();
              },
            }),
          }),
        }),
    },
  };
});
vi.mock("@playa-os/db/schema", () => ({
  profiles: { id: "id", orgId: "org", status: "status", role: "role" },
  applications: { userId: "app-user", year: "app-year", orgId: "app-org", eventId: "app-event", id: "app-id" },
}));
// The shared writer runs against real rows in the RLS run; here it records each call in order.
vi.mock("../applications/approval-participation", () => ({
  writeConfirmedParticipation: async (
    _tx: unknown,
    target: { profileId: string; scope: unknown },
    ...rest: unknown[]
  ) => {
    m.order.push(`participation:${target.profileId}`);
    return m.write(target, ...rest);
  },
}));
// The capacity check counts real rows in the RLS run; here it records each event and its profiles.
vi.mock("../participation/event-seats", () => ({
  seatEventOf: async () => m.annualSeatEvent,
  assertEventSeats: async (_tx: unknown, _orgId: string, eventId: string, ids: string[]) => {
    m.order.push(`seats:${eventId}:${ids.join(",")}`);
    return m.seats(eventId, ids);
  },
}));
// The org and profile locks run against real rows in the RLS run; here they record their order.
vi.mock("../participation/org-lock", () => ({
  lockOrgKeyShare: async () => {
    m.order.push("org-locked");
  },
}));
// The event check reads real rows FOR SHARE in the RLS run; here it records the ids it was given.
vi.mock("../org/event-writable", () => ({
  assertEventsWritable: async (_tx: unknown, _orgId: string, ids: (string | null)[], options: unknown) => {
    m.order.push(`events-locked:${ids.join(",")}`);
    m.eventsLockOptions.push(options);
    return m.eventsWritable(ids);
  },
}));
vi.mock("drizzle-orm", () => ({
  eq: (...a: unknown[]) => a,
  and: (...a: unknown[]) => a,
  inArray: (...a: unknown[]) => a,
  asc: (...a: unknown[]) => a,
  ne: (...a: unknown[]) => a,
  isNull: (...a: unknown[]) => ["isNull", ...a],
  isNotNull: (...a: unknown[]) => ["isNotNull", ...a],
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings: [...strings], values }),
}));

import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";

import { promoteToActive } from "./accounts-promote-to-active";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  m.rows = [{ id: "profile", status: "registered" }];
  m.existingApps = [];
  m.updated = [{ id: "profile" }];
  m.order.length = 0;
  m.conflictOptions.length = 0;
  m.eventsWritable.mockReset();
  m.write.mockReset();
  m.seats.mockReset();
  m.annualSeatEvent = null;
  m.eventsLockOptions.length = 0;
});
const ANNUAL = { year: 2030 };
it("locks org, profiles, then applications, and approves the application before promoting the profile", async () => {
  expect(await promoteToActive("org", ["profile", "profile"], ANNUAL)).toEqual({ promoted: 1 });
  expect(m.order).toEqual([
    "org-locked",
    "profiles-locked:update",
    "applications-locked",
    "events-locked:",
    "application-approved",
    "profile-active",
    "participation:profile",
  ]);
  expect(m.insert).toHaveBeenCalledWith(expect.anything(), [
    { userId: "profile", year: 2030, eventId: null, orgId: "org", status: "approved" },
  ]);
  expect(m.conflictOptions[0]).toMatchObject({ targetWhere: ["isNull", "app-event"] });
  expect(m.write).toHaveBeenCalledWith({ orgId: "org", profileId: "profile", scope: { year: 2030 } }, {});
});
it("creates a missing application in the scope's event and writes that event's participation", async () => {
  await promoteToActive("org", ["profile"], { eventId: EVENT_ID, year: 2030 });
  expect(m.insert).toHaveBeenCalledWith(expect.anything(), [
    { userId: "profile", year: 2030, eventId: EVENT_ID, orgId: "org", status: "approved" },
  ]);
  expect(m.conflictOptions[0]).toMatchObject({
    target: ["app-org", "app-event", "app-user"],
    targetWhere: ["isNotNull", "app-event"],
  });
  expect(m.write).toHaveBeenCalledWith({ orgId: "org", profileId: "profile", scope: { eventId: EVENT_ID } }, {});
});
it("approves an existing application in place, keeping its event", async () => {
  m.existingApps = [{ id: "app-1", userId: "profile", eventId: EVENT_ID }];
  expect(await promoteToActive("org", ["profile"], ANNUAL)).toEqual({ promoted: 1 });
  expect(m.appUpdate).toHaveBeenCalledWith({ status: "approved" }, [
    [
      ["app-org", "org"],
      ["app-id", ["app-1"]],
    ],
  ]);
  // Only status changes: no new application row, so the existing one keeps its event_id.
  expect(m.insert).not.toHaveBeenCalled();
  // The participation follows the application's own event, not the annual scope passed in.
  expect(m.write).toHaveBeenCalledWith({ orgId: "org", profileId: "profile", scope: { eventId: EVENT_ID } }, {});
  expect(m.order).toEqual([
    "org-locked",
    "profiles-locked:update",
    "applications-locked",
    `events-locked:${EVENT_ID},`,
    `seats:${EVENT_ID}:profile`,
    "application-approved",
    "profile-active",
    "participation:profile",
  ]);
});
it("checks every event the batch writes into, after the application locks (playa-0i3qp.11.2.39)", async () => {
  const OTHER_EVENT = "22222222-2222-4222-8222-222222222222";
  m.rows = [
    { id: "a", status: "registered" },
    { id: "b", status: "registered" },
  ];
  m.updated = [{ id: "a" }, { id: "b" }];
  m.existingApps = [{ id: "app-a", userId: "a", eventId: OTHER_EVENT }];
  await promoteToActive("org", ["a", "b"], { eventId: EVENT_ID, year: 2030 });
  expect(m.order.slice(0, 4)).toEqual([
    "org-locked",
    "profiles-locked:update",
    "applications-locked",
    `events-locked:${OTHER_EVENT},${EVENT_ID}`,
  ]);
});
it("refuses the whole batch before any write when one of its events is archived", async () => {
  m.existingApps = [{ id: "app-1", userId: "profile", eventId: EVENT_ID }];
  m.eventsWritable.mockRejectedValueOnce(new EventReadOnlyError(EVENT_ID));
  await expect(promoteToActive("org", ["profile"], ANNUAL)).rejects.toMatchObject({
    code: "EVENT_READ_ONLY",
    extra: { eventId: EVENT_ID },
  });
  expect(m.appUpdate).not.toHaveBeenCalled();
  expect(m.insert).not.toHaveBeenCalled();
  expect(m.order).not.toContain("profile-active");
});
it.each([
  ["no scope", undefined],
  ["an out-of-range year", { year: 1999 }],
])("refuses %s before any read, rather than reading the active year or the clock", async (_label, scope) => {
  await expect(promoteToActive("org", ["profile"], scope as never)).rejects.toThrow("Choose the event or camp year");
  expect(m.order).toEqual([]);
  expect(m.insert).not.toHaveBeenCalled();
});
it("refuses a profile with applications to several events this year", async () => {
  m.existingApps = [
    { id: "app-1", userId: "profile" },
    { id: "app-2", userId: "profile" },
  ];
  await expect(promoteToActive("org", ["profile"], ANNUAL)).rejects.toThrow("several events");
  expect(m.appUpdate).not.toHaveBeenCalled();
});
it("rejects foreign or missing IDs before changing active-year state", async () => {
  await expect(promoteToActive("org", ["profile", "foreign"], ANNUAL)).rejects.toThrow("not found");
  expect(m.insert).not.toHaveBeenCalled();
});
it("rejects concurrent promotions inside the transaction", async () => {
  m.updated = [];
  await expect(promoteToActive("org", ["profile"], ANNUAL)).rejects.toThrow("already active");
  expect(m.order).toEqual([
    "org-locked",
    "profiles-locked:update",
    "applications-locked",
    "events-locked:",
    "application-approved",
    "profile-active",
  ]);
});
it("locks the batch's events FOR UPDATE with the annual main event, and checks seats per event", async () => {
  const MAIN_EVENT = "33333333-3333-4333-8333-333333333333";
  m.annualSeatEvent = MAIN_EVENT;
  m.rows = [
    { id: "a", status: "registered" },
    { id: "b", status: "registered" },
  ];
  m.updated = [{ id: "a" }, { id: "b" }];
  m.existingApps = [{ id: "app-a", userId: "a", eventId: EVENT_ID }];
  await promoteToActive("org", ["a", "b"], ANNUAL);
  expect(m.eventsLockOptions[0]).toEqual({ lock: "update", alsoLock: [MAIN_EVENT] });
  // `b` has no application, so it is promoted on the annual path and its seat is the main event's.
  expect(m.order).toContain(`seats:${EVENT_ID}:a`);
  expect(m.order).toContain(`seats:${MAIN_EVENT}:b`);
});
it("refuses the whole batch with 'event is full' before any write", async () => {
  const { ConflictError } = await import("@playa-os/portal-infra/errors");
  m.existingApps = [{ id: "app-1", userId: "profile", eventId: EVENT_ID }];
  m.seats.mockRejectedValueOnce(new ConflictError("This event is full (2/2 confirmed)."));
  await expect(promoteToActive("org", ["profile"], ANNUAL)).rejects.toThrow("This event is full");
  expect(m.appUpdate).not.toHaveBeenCalled();
  expect(m.order).not.toContain("profile-active");
  expect(m.write).not.toHaveBeenCalled();
});

it("lowercases ids before any lookup, so an uppercase id is promoted once under its stored id", async () => {
  m.rows = [{ id: "abc", status: "registered" }];
  m.updated = [{ id: "abc" }];
  m.existingApps = [{ id: "app-1", userId: "abc", eventId: EVENT_ID }];
  await promoteToActive("org", ["ABC", "abc"], ANNUAL);
  expect(m.write).toHaveBeenCalledTimes(1);
  expect(m.write.mock.calls[0][0]).toMatchObject({ profileId: "abc", scope: { eventId: EVENT_ID } });
  expect(m.insert).not.toHaveBeenCalled();
});
