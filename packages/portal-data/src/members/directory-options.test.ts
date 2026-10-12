import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  active: vi.fn(),
  select: vi.fn(),
  join: vi.fn(),
  where: vi.fn(),
  assignment: vi.fn(),
  types: vi.fn(),
}));
vi.mock("../queries/active-year", () => ({ getActiveYear: m.active }));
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

import { getMemberDirectoryOptions, MissingDirectoryCampYearError } from "./directory-options";

const sql = (condition: SQL) => new PgDialect().sqlToQuery(condition);
beforeEach(() => {
  vi.resetAllMocks();
  m.active.mockResolvedValue({ year: 2030 });
  m.assignment.mockResolvedValue([{ shelterId: "my-shelter" }]);
  m.types.mockResolvedValue([{ id: "type", name: "Build" }]);
});
it("pins both tenant sides and self confirmed membership to the configured camp year", async () => {
  expect(await getMemberDirectoryOptions({ orgId: "org", profileId: "self" })).toEqual({
    year: 2030,
    myShelterId: "my-shelter",
    shiftTypes: [{ id: "type", name: "Build" }],
  });
  expect(m.active).toHaveBeenCalledWith("org");
  expect(sql(m.join.mock.calls[0][0]).params).toEqual(["org"]);
  const membership = sql(m.where.mock.calls[0][0]);
  expect(membership.params).toEqual(["org", "self", "confirmed", 2030]);
  expect(membership.sql).toContain('"shelters"."year"');
  expect(sql(m.where.mock.calls[1][0]).params).toEqual(["org"]);
  expect(Object.keys(m.select.mock.calls[1][0])).toEqual(["id", "name"]);
});
it("returns null when no current confirmed assignment exists", async () => {
  m.assignment.mockResolvedValue([]);
  expect((await getMemberDirectoryOptions({ orgId: "org", profileId: "self" })).myShelterId).toBeNull();
});
it("does not substitute the calendar year when no active year exists", async () => {
  m.active.mockResolvedValue(null);
  await expect(getMemberDirectoryOptions({ orgId: "org", profileId: "self" })).rejects.toBeInstanceOf(
    MissingDirectoryCampYearError,
  );
  expect(m.select).not.toHaveBeenCalled();
});
it("propagates database failure instead of showing empty choices", async () => {
  m.types.mockRejectedValue(new Error("offline"));
  await expect(getMemberDirectoryOptions({ orgId: "org", profileId: "self" })).rejects.toThrow("offline");
});
