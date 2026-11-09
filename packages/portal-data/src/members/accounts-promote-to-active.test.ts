import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  rows: [] as unknown[],
  existingApps: [] as { id: string; userId: string; eventId?: string | null }[],
  eventsWritable: vi.fn(),
  order: [] as string[],
  scope: vi.fn(),
  updated: [] as unknown[],
  insert: vi.fn(),
  appUpdate: vi.fn(),
  conflictOptions: [] as unknown[],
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
                onConflictDoNothing: async () => {
                  m.order.push("camp-year");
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
  memberCampYears: { userId: "year-user", year: "year", orgId: "org" },
}));
vi.mock("../applications/application-scope", () => ({ resolveApplicationScope: m.scope }));
// The org and profile locks run against real rows in the RLS run; here they record their order.
vi.mock("../participation/org-lock", () => ({
  lockOrgKeyShare: async () => {
    m.order.push("org-locked");
  },
}));
vi.mock("../shelters/profile-lock", () => ({
  lockShelterProfiles: async (_tx: unknown, _orgId: string, ids: string[]) => {
    m.order.push(`profiles-locked:${ids.join(",")}`);
    return new Set(ids);
  },
}));
// The event check reads real rows FOR SHARE in the RLS run; here it records the ids it was given.
vi.mock("../org/event-writable", () => ({
  assertEventsWritable: async (_tx: unknown, _orgId: string, ids: (string | null)[]) => {
    m.order.push(`events-locked:${ids.join(",")}`);
    return m.eventsWritable(ids);
  },
}));
vi.mock("drizzle-orm", () => ({
  eq: (...a: unknown[]) => a,
  and: (...a: unknown[]) => a,
  inArray: (...a: unknown[]) => a,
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
  m.scope.mockResolvedValue({ status: "resolved", year: 2030, eventId: null });
});
it("locks org, profiles, then applications, and approves the application before promoting the profile", async () => {
  expect(await promoteToActive("org", ["profile", "profile"])).toEqual({ promoted: 1 });
  expect(m.scope).toHaveBeenCalledWith("org");
  expect(m.order).toEqual([
    "org-locked",
    "profiles-locked:profile",
    "applications-locked",
    "events-locked:",
    "application-approved",
    "profile-active",
    "camp-year",
  ]);
  expect(m.insert).toHaveBeenCalledWith(expect.anything(), [
    { userId: "profile", year: 2030, eventId: null, orgId: "org", status: "approved" },
  ]);
  expect(m.conflictOptions[0]).toMatchObject({ targetWhere: ["isNull", "app-event"] });
});
it("creates a missing application in the active year's single event", async () => {
  m.scope.mockResolvedValue({ status: "resolved", year: 2030, eventId: EVENT_ID });
  await promoteToActive("org", ["profile"]);
  expect(m.insert).toHaveBeenCalledWith(expect.anything(), [
    { userId: "profile", year: 2030, eventId: EVENT_ID, orgId: "org", status: "approved" },
  ]);
  expect(m.conflictOptions[0]).toMatchObject({
    target: ["app-org", "app-event", "app-user"],
    targetWhere: ["isNotNull", "app-event"],
  });
});
it("approves an existing application in place, keeping its event", async () => {
  m.existingApps = [{ id: "app-1", userId: "profile", eventId: EVENT_ID }];
  m.scope.mockResolvedValue({ status: "event_required", year: 2030, candidates: [] });
  expect(await promoteToActive("org", ["profile"])).toEqual({ promoted: 1 });
  expect(m.appUpdate).toHaveBeenCalledWith({ status: "approved" }, [
    [
      ["app-org", "org"],
      ["app-id", ["app-1"]],
    ],
  ]);
  // Only status changes: no new application row, so the existing one keeps its event_id.
  expect(m.insert).toHaveBeenCalledTimes(1); // member_camp_years only
  expect(m.order).toEqual([
    "org-locked",
    "profiles-locked:profile",
    "applications-locked",
    `events-locked:${EVENT_ID},`,
    "application-approved",
    "profile-active",
    "camp-year",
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
  m.scope.mockResolvedValue({ status: "resolved", year: 2030, eventId: EVENT_ID });
  await promoteToActive("org", ["a", "b"]);
  expect(m.order.slice(0, 4)).toEqual([
    "org-locked",
    "profiles-locked:a,b",
    "applications-locked",
    `events-locked:${OTHER_EVENT},${EVENT_ID}`,
  ]);
});
it("refuses the whole batch before any write when one of its events is archived", async () => {
  m.existingApps = [{ id: "app-1", userId: "profile", eventId: EVENT_ID }];
  m.eventsWritable.mockRejectedValueOnce(new EventReadOnlyError(EVENT_ID));
  await expect(promoteToActive("org", ["profile"])).rejects.toMatchObject({
    code: "EVENT_READ_ONLY",
    extra: { eventId: EVENT_ID },
  });
  expect(m.appUpdate).not.toHaveBeenCalled();
  expect(m.insert).not.toHaveBeenCalled();
  expect(m.order).not.toContain("profile-active");
});
it("refuses to pick an event for a profile with no application in an ambiguous year", async () => {
  m.scope.mockResolvedValue({ status: "event_required", year: 2030, candidates: [] });
  await expect(promoteToActive("org", ["profile"])).rejects.toThrow("several events");
  expect(m.order).not.toContain("profile-active");
});
it("refuses a profile with applications to several events this year", async () => {
  m.existingApps = [
    { id: "app-1", userId: "profile" },
    { id: "app-2", userId: "profile" },
  ];
  await expect(promoteToActive("org", ["profile"])).rejects.toThrow("several events");
  expect(m.appUpdate).not.toHaveBeenCalled();
});
it("rejects foreign or missing IDs before changing active-year state", async () => {
  await expect(promoteToActive("org", ["profile", "foreign"])).rejects.toThrow("not found");
  expect(m.insert).not.toHaveBeenCalled();
});
it("requires a configured active camp year rather than guessing server calendar year", async () => {
  m.scope.mockResolvedValue({ status: "no_active_year" });
  await expect(promoteToActive("org", ["profile"])).rejects.toThrow("active camp year");
  expect(m.insert).not.toHaveBeenCalled();
});
it("rejects concurrent promotions inside the transaction", async () => {
  m.updated = [];
  await expect(promoteToActive("org", ["profile"])).rejects.toThrow("already active");
  expect(m.order).toEqual([
    "org-locked",
    "profiles-locked:profile",
    "applications-locked",
    "events-locked:",
    "application-approved",
    "profile-active",
  ]);
});
