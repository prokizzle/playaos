import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ results: [] as unknown[][], wheres: [] as unknown[] }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => {
      const result = Promise.resolve(m.results.shift() ?? []);
      const chain = result as unknown as Record<string, unknown>;
      for (const method of ["from", "innerJoin", "orderBy"]) chain[method] = () => chain;
      chain.where = (where: unknown) => {
        m.wheres.push(where);
        return chain;
      };
      return chain;
    },
  },
}));

const { getAdminMemberExport } = await import("./admin-export");
const dialect = new PgDialect();

beforeEach(() => {
  m.results = [];
  m.wheres = [];
});

describe("getAdminMemberExport", () => {
  it("returns nothing and skips the year queries when the camp has no active members", async () => {
    await expect(getAdminMemberExport("org-1", { year: 2030 })).resolves.toEqual([]);
    expect(m.wheres).toHaveLength(1);
  });

  it("derives dues, RV, shelter and attendance flags for the requested year only", async () => {
    m.results.push(
      [
        { id: "p1", email: "a@example.com", firstName: "A", lastName: "One", status: "active", role: "member" },
        { id: "p2", email: "b@example.com", firstName: "B", lastName: "Two", status: "active", role: "admin" },
      ],
      [
        { userId: "p1", duesType: "supporter_dues" },
        { userId: "p1", duesType: "rv_30amp" },
        { userId: "p2", duesType: "donation" },
      ],
      [
        { ownerUserId: "p1", shelterType: "rv" },
        { ownerUserId: "p2", shelterType: "tent" },
      ],
      [
        { userId: "p1", response: "attending" },
        { userId: "p2", response: "not_attending" },
      ],
    );
    await expect(getAdminMemberExport("org-1", { year: 2030 })).resolves.toEqual([
      {
        email: "a@example.com",
        firstName: "A",
        lastName: "One",
        status: "active",
        role: "member",
        hasPaidBaseDues: true,
        hasPaidRvDues: true,
        ownsRvShelter: true,
        shelterType: "rv",
        isAttending: true,
      },
      {
        email: "b@example.com",
        firstName: "B",
        lastName: "Two",
        status: "active",
        role: "admin",
        hasPaidBaseDues: false,
        hasPaidRvDues: false,
        ownsRvShelter: false,
        shelterType: "tent",
        isAttending: false,
      },
    ]);
  });

  it("counts only succeeded, unrefunded payments of the camp for that year", async () => {
    m.results.push([{ id: "p1", email: "a@example.com", firstName: "A", lastName: null, status: "active" }]);
    await getAdminMemberExport("org-1", { year: 2030 });
    const members = dialect.sqlToQuery(m.wheres[0] as SQL);
    expect(members.params).toEqual(["org-1", "active"]);
    const dues = dialect.sqlToQuery(m.wheres[1] as SQL);
    expect(dues.sql).toContain('"dues_payments"."refunded" =');
    expect(dues.sql).toContain('"payments"."payment_status" =');
    expect(dues.sql).toContain('"payments"."refunded_at" is null');
    expect(dues.params).toEqual(expect.arrayContaining(["org-1", 2030, "p1", false, "succeeded"]));
    for (const where of m.wheres.slice(2)) expect(dialect.sqlToQuery(where as SQL).params).toContain(2030);
  });

  it("reads only rows with no event on the annual path, so a same-year event never mixes in", async () => {
    m.results.push([{ id: "p1", email: "a@example.com", firstName: "A", lastName: null, status: "active" }]);
    await getAdminMemberExport("org-1", { year: 2030 });
    const [dues, shelters, attendance] = m.wheres.slice(1).map((where) => dialect.sqlToQuery(where as SQL).sql);
    expect(dues).toContain('"dues_payments"."event_id" is null');
    expect(shelters).toContain('"shelters"."event_id" is null');
    expect(attendance).toContain('"member_camp_years"');
  });

  it("reads the event's own dues lines, shelters and participations on the event path (ADR-132)", async () => {
    m.results.push([{ id: "p1", email: "a@example.com", firstName: "A", lastName: null, status: "active" }]);
    await getAdminMemberExport("org-1", { year: 2030, eventId: "event-a" });
    const [dues, shelters, attendance] = m.wheres.slice(1).map((where) => dialect.sqlToQuery(where as SQL));
    for (const query of [dues, shelters, attendance]) {
      expect(query.params).toContain("event-a");
      expect(query.params).not.toContain(2030);
    }
    expect(dues?.sql).toContain('"dues_payments"."event_id" =');
    expect(shelters?.sql).toContain('"shelters"."event_id" =');
    expect(attendance?.sql).toContain('"event_participations"."event_id" =');
  });
});
