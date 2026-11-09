import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  select: vi.fn(),
  join: vi.fn(),
  where: vi.fn(),
  assignment: vi.fn(),
  types: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: (projection: unknown) => {
      m.select(projection);
      return {
        from: () => ({
          innerJoin: (_table: unknown, condition: SQL) => {
            m.join(condition);
            return {
              where: (condition: SQL) => {
                m.where(condition);
                return { orderBy: () => ({ limit: m.assignment }) };
              },
            };
          },
          where: (condition: SQL) => {
            m.where(condition);
            return { orderBy: m.types };
          },
        }),
      };
    },
  },
}));

import { getMemberDirectoryOptions } from "./directory-options";

const sql = (condition: SQL) => new PgDialect().sqlToQuery(condition);
const self = { orgId: "org", profileId: "self" };
beforeEach(() => {
  vi.resetAllMocks();
  m.assignment.mockResolvedValue([{ shelterId: "my-shelter" }]);
  m.types.mockResolvedValue([{ id: "type", name: "Build" }]);
});

it("reads the self shelter in the annual scope's year, as before (playa-0i3qp.11.4.9)", async () => {
  expect(await getMemberDirectoryOptions(self, { year: 2030 })).toEqual({
    year: 2030,
    myShelterId: "my-shelter",
    shiftTypes: [{ id: "type", name: "Build" }],
  });
  expect(sql(m.join.mock.calls[0][0]).params).toEqual(["org"]);
  const membership = sql(m.where.mock.calls[0][0]);
  expect(membership.params).toEqual(["org", "self", "confirmed", 2030]);
  expect(membership.sql).toContain('"shelters"."year"');
  expect(sql(m.where.mock.calls[1][0]).params).toEqual(["org"]);
  expect(Object.keys(m.select.mock.calls[1][0])).toEqual(["id", "name"]);
});

it("reads the self shelter in the scope's event, not by year, so a same-year event B shelter is excluded", async () => {
  expect(await getMemberDirectoryOptions(self, { year: 2030, eventId: "event-a" })).toMatchObject({
    year: 2030,
    myShelterId: "my-shelter",
  });
  const membership = sql(m.where.mock.calls[0][0]);
  expect(membership.params).toEqual(["org", "self", "confirmed", "event-a"]);
  expect(membership.sql).toContain('"shelters"."event_id"');
  expect(membership.sql).not.toContain('"shelters"."year"');
});

it("matches the annual scope by year alone, so an event shelter of that year still counts", async () => {
  // Product note (playa-0i3qp.11.4.9): annual reads keep today's results; no event_id IS NULL filter.
  await getMemberDirectoryOptions(self, { year: 2030 });
  expect(sql(m.where.mock.calls[0][0]).sql).not.toContain('"shelters"."event_id"');
});

it("keeps shift types organization-wide in either scope", async () => {
  await getMemberDirectoryOptions(self, { year: 2030, eventId: "event-a" });
  expect(sql(m.where.mock.calls[1][0]).params).toEqual(["org"]);
});

it("returns null when no confirmed assignment exists in scope", async () => {
  m.assignment.mockResolvedValue([]);
  expect((await getMemberDirectoryOptions(self, { year: 2030 })).myShelterId).toBeNull();
});

it("propagates database failure instead of showing empty choices", async () => {
  m.types.mockRejectedValue(new Error("offline"));
  await expect(getMemberDirectoryOptions(self, { year: 2030 })).rejects.toThrow("offline");
});
