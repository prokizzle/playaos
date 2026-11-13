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

// A year whose only event is a draft resolves to the annual scope for a member (ADR-128,
// playa-0i3qp.11.127). A shelter of that draft event keeps its year, so the annual year match alone
// would still return it as `myShelterId` (#2517 review round 2).
it("leaves a draft event's shelter out of the annual match for a caller who cannot see drafts", async () => {
  await getMemberDirectoryOptions(self, { year: 2030 }, { hideDraftEvents: true });
  const membership = sql(m.where.mock.calls[0][0]);
  expect(membership.sql).toContain('"shelters"."year" = $4');
  expect(membership.sql).toContain(
    '("shelters"."event_id" is null or "shelters"."event_id" not in (select "id" from "events" where ("events"."org_id" = $5 and "events"."status" = $6)))',
  );
  expect(membership.params).toEqual(["org", "self", "confirmed", 2030, "org", "draft"]);
});

it("keeps the year-only match for a caller who sees drafts, and an event scope reads that event only", async () => {
  await getMemberDirectoryOptions(self, { year: 2030 }, { hideDraftEvents: false });
  expect(sql(m.where.mock.calls[0][0]).sql).not.toContain("events");
  await getMemberDirectoryOptions(self, { year: 2030, eventId: "event-1" }, { hideDraftEvents: true });
  const scoped = sql(m.where.mock.calls[2][0]);
  expect(scoped.sql).not.toContain('"events"');
  expect(scoped.params).toEqual(["org", "self", "confirmed", "event-1"]);
});
