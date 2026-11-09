import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ where: vi.fn(), rows: [] as { userId: string; name: string }[] }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: (condition: unknown) => {
            h.where(condition);
            return { orderBy: async () => h.rows };
          },
        }),
      }),
    }),
  },
}));

import { getScopeTeamNamesByProfile } from "./scope-team-names";

const dialect = new PgDialect();
const ORG = "org-1";
const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function whereSql() {
  return dialect.sqlToQuery(h.where.mock.calls[0]?.[0] as SQL);
}

describe("getScopeTeamNamesByProfile (#2352 review)", () => {
  beforeEach(() => {
    h.where.mockReset();
    h.rows = [];
  });

  it("reads event A's teams, not every team of A's year, when two events share the year", async () => {
    await getScopeTeamNamesByProfile(ORG, { kind: "event", event: { id: EVENT_A } as never, year: 2027 }, ["m1"]);

    const { sql, params } = whereSql();
    // Event-stamped teams for A, or legacy event-less teams whose provenance is A. Event B's teams
    // in 2027 match neither, so they cannot reach A's admin title.
    expect(sql).toContain('"admin_teams"."event_id" = $');
    expect(sql).toContain("lcy.event_id = $");
    expect(params).toContain(EVENT_A);
    expect(params).not.toContain(2027);
  });

  it("keeps the year filter on the annual path, for event-less teams only", async () => {
    await getScopeTeamNamesByProfile(ORG, { kind: "annual", year: 2027 }, ["m1"]);

    const { sql, params } = whereSql();
    expect(sql).toContain('"admin_teams"."event_id" is null and "admin_teams"."year" = $');
    expect(params).toContain(2027);
  });

  it("groups names by profile in query order", async () => {
    h.rows = [
      { userId: "m1", name: "Build" },
      { userId: "m2", name: "Kitchen" },
      { userId: "m1", name: "Strike" },
    ];

    const names = await getScopeTeamNamesByProfile(ORG, { kind: "annual", year: 2027 }, ["m1", "m2"]);

    expect(names).toEqual(
      new Map([
        ["m1", ["Build", "Strike"]],
        ["m2", ["Kitchen"]],
      ]),
    );
  });

  it("queries nothing for no profiles", async () => {
    await expect(getScopeTeamNamesByProfile(ORG, { kind: "annual", year: 2027 }, [])).resolves.toEqual(new Map());
    expect(h.where).not.toHaveBeenCalled();
  });
});
