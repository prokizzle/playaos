import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  rows: [] as unknown[],
  order: [] as string[],
  year: vi.fn(),
  updated: [] as unknown[],
  insert: vi.fn(),
  conflictOptions: [] as unknown[],
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({ from: () => ({ where: async () => m.rows }) }),
    transaction: (run: (tx: unknown) => unknown) =>
      run({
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
        update: () => ({
          set: () => ({
            where: () => ({
              returning: async () => {
                m.order.push("profile-active");
                return m.updated;
              },
            }),
          }),
        }),
      }),
  },
}));
vi.mock("@playa-os/db/schema", () => ({
  profiles: { id: "id", orgId: "org", status: "status", role: "role" },
  applications: { userId: "app-user", year: "app-year", orgId: "app-org", eventId: "app-event" },
  memberCampYears: { userId: "year-user", year: "year", orgId: "org" },
}));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: m.year }));
vi.mock("drizzle-orm", () => ({
  eq: (...a: unknown[]) => a,
  and: (...a: unknown[]) => a,
  inArray: (...a: unknown[]) => a,
  ne: (...a: unknown[]) => a,
  isNull: (...a: unknown[]) => a,
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings: [...strings], values }),
}));

import { promoteToActive } from "./accounts-promote-to-active";

beforeEach(() => {
  vi.clearAllMocks();
  m.rows = [{ id: "profile", status: "registered" }];
  m.updated = [{ id: "profile" }];
  m.order.length = 0;
  m.conflictOptions.length = 0;
  m.year.mockResolvedValue({ year: 2030 });
});
it("uses active camp year and approves application before profile promotion", async () => {
  expect(await promoteToActive("org", ["profile", "profile"])).toEqual({ promoted: 1 });
  expect(m.year).toHaveBeenCalledWith("org");
  expect(m.order).toEqual(["application-approved", "profile-active", "camp-year"]);
  expect(m.insert).toHaveBeenCalledWith(expect.anything(), [
    { userId: "profile", year: 2030, orgId: "org", status: "approved" },
  ]);
  expect(m.conflictOptions[0]).toMatchObject({ targetWhere: ["app-event"] });
});
it("rejects foreign or missing IDs before changing active-year state", async () => {
  await expect(promoteToActive("org", ["profile", "foreign"])).rejects.toThrow("not found");
  expect(m.insert).not.toHaveBeenCalled();
});
it("requires a configured active camp year rather than guessing server calendar year", async () => {
  m.year.mockResolvedValue(null);
  await expect(promoteToActive("org", ["profile"])).rejects.toThrow("active camp year");
  expect(m.insert).not.toHaveBeenCalled();
});
it("rejects concurrent promotions inside the transaction", async () => {
  m.updated = [];
  await expect(promoteToActive("org", ["profile"])).rejects.toThrow("already active");
  expect(m.order).toEqual(["application-approved", "profile-active"]);
});
