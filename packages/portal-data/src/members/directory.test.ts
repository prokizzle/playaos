import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ where: vi.fn(), rows: [] as unknown[], profile: vi.fn() }));

vi.mock("@playa-os/db/client", () => {
  const chain = {
    where: (condition: unknown) => {
      h.where(condition);
      const result = Promise.resolve(h.rows);
      return Object.assign(result, { limit: async () => h.rows, orderBy: async () => h.rows });
    },
  };
  return { dbAdmin: { select: () => ({ from: () => chain }), query: { profiles: { findFirst: h.profile } } } };
});

import {
  canAccessDirectoryInScope,
  getDirectoryAttendance,
  getDirectoryYearsAttended,
  hasPaidBaseDuesInScope,
} from "./directory";

const dialect = new PgDialect();
const ORG = "org-1";
const EVENT_SCOPE = { kind: "event", event: { id: "event-a" }, year: 2031 } as const;
const ANNUAL_SCOPE = { kind: "annual", year: 2031 } as const;

function whereSql() {
  return dialect.sqlToQuery(h.where.mock.calls[0]?.[0] as SQL);
}

beforeEach(() => {
  h.where.mockReset();
  h.profile.mockReset();
  h.rows = [];
});

describe("canAccessDirectoryInScope (playa-0i3qp.11.73)", () => {
  it.each(["admin", "super_admin"])("lets a %s in without reading dues", async (role) => {
    h.profile.mockResolvedValue({ role });

    await expect(canAccessDirectoryInScope(ORG, "m-1", EVENT_SCOPE)).resolves.toBe(true);

    expect(h.where).not.toHaveBeenCalled();
  });

  it("reads a member's dues in the rendered scope, never the clock year", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2041-03-01T00:00:00Z"));
    try {
      h.profile.mockResolvedValue({ role: "member" });
      h.rows = [{ hasPaidBaseDues: true }];

      await expect(canAccessDirectoryInScope(ORG, "m-1", ANNUAL_SCOPE)).resolves.toBe(true);

      const { params } = whereSql();
      expect(params).toEqual(expect.arrayContaining([ORG, "m-1", 2031]));
      expect(params).not.toContain(2041);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it("refuses a member without paid dues, and a profile outside the org", async () => {
    h.profile.mockResolvedValueOnce({ role: "member" }).mockResolvedValueOnce(undefined);

    await expect(canAccessDirectoryInScope(ORG, "m-1", EVENT_SCOPE)).resolves.toBe(false);
    await expect(canAccessDirectoryInScope(ORG, "m-2", EVENT_SCOPE)).resolves.toBe(false);
  });
});

describe("hasPaidBaseDuesInScope (playa-0i3qp.11.2.21)", () => {
  it("reads the event's dues on an event, not the year's", async () => {
    h.rows = [{ hasPaidBaseDues: true }];

    await expect(hasPaidBaseDuesInScope(ORG, "m-1", EVENT_SCOPE)).resolves.toBe(true);

    const { sql, params } = whereSql();
    expect(sql).toContain('"event_member_dues_status"."event_id" = $');
    expect(params).toEqual(expect.arrayContaining([ORG, "m-1", "event-a"]));
    expect(params).not.toContain(2031);
  });

  it("reads the camp year's dues on the annual path", async () => {
    await expect(hasPaidBaseDuesInScope(ORG, "m-1", ANNUAL_SCOPE)).resolves.toBe(false);

    const { sql, params } = whereSql();
    expect(sql).toContain('"member_dues_status"."year" = $');
    expect(params).toEqual(expect.arrayContaining([ORG, "m-1", 2031]));
  });
});

describe("getDirectoryAttendance (playa-0i3qp.11.2.21)", () => {
  it("reads the event's attending participations", async () => {
    h.rows = [{ profileId: "m-1", arrivalDate: "2031-08-20", departureDate: null }];

    const attendance = await getDirectoryAttendance(ORG, EVENT_SCOPE);

    const { sql, params } = whereSql();
    expect(sql).toContain('"event_participations"."event_id" = $');
    expect(sql).toContain('"event_participations"."attendance_response" = $');
    expect(params).toEqual(expect.arrayContaining([ORG, "event-a", "attending"]));
    expect(attendance.get("m-1")).toEqual({ arrivalDate: "2031-08-20", departureDate: null });
  });

  it.each(["cancelled", "declined"])(
    "excludes a %s participation that still says attending (#2359 review)",
    async (status) => {
      await getDirectoryAttendance(ORG, EVENT_SCOPE);

      const { sql, params } = whereSql();
      expect(sql).toContain('"event_participations"."status" in (');
      expect(params).toEqual(expect.arrayContaining(["pending", "confirmed", "waitlisted"]));
      expect(params).not.toContain(status);
    },
  );

  it("reads the camp year's attending rows on the annual path, narrowed to one member", async () => {
    await getDirectoryAttendance(ORG, ANNUAL_SCOPE, "m-2");

    const { sql, params } = whereSql();
    expect(sql).toContain('"member_camp_years"."year" = $');
    expect(sql).toContain('"member_camp_years"."user_id" = $');
    expect(params).toEqual(expect.arrayContaining([ORG, 2031, "attending", "m-2"]));
  });
});

describe("getDirectoryYearsAttended (playa-0i3qp.11.2.21)", () => {
  it("groups the org's annual history by member in query order", async () => {
    h.rows = [
      { profileId: "m-1", year: 2029 },
      { profileId: "m-2", year: 2030 },
      { profileId: "m-1", year: 2031 },
    ];

    const years = await getDirectoryYearsAttended(ORG);

    expect(whereSql().params).toEqual([ORG]);
    expect(years).toEqual(
      new Map([
        ["m-1", [2029, 2031]],
        ["m-2", [2030]],
      ]),
    );
  });
});
