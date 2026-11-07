import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Records the Drizzle chain each query builds so the tests can render the real join and WHERE SQL
 * against the real schema. The rendered text is what proves the org scoping and the window rules.
 */
interface RecordedQuery {
  fields: Record<string, unknown>;
  joins: Array<{ kind: "inner" | "left"; on: SQL }>;
  where?: SQL;
  orderBy: unknown[];
}

const { recorded, executed, result } = vi.hoisted(() => ({
  recorded: [] as RecordedQuery[],
  executed: [] as SQL[],
  result: { rows: [] as unknown[] },
}));

vi.mock("@playa-os/db/client", () => {
  const select = (fields: Record<string, unknown>) => {
    const query: RecordedQuery = { fields, joins: [], orderBy: [] };
    recorded.push(query);
    const chain = {
      from: () => chain,
      innerJoin: (_table: unknown, on: SQL) => {
        query.joins.push({ kind: "inner", on });
        return chain;
      },
      leftJoin: (_table: unknown, on: SQL) => {
        query.joins.push({ kind: "left", on });
        return chain;
      },
      where: (where: SQL) => {
        query.where = where;
        return chain;
      },
      orderBy: (...order: unknown[]) => {
        query.orderBy = order;
        return chain;
      },
      // biome-ignore lint/suspicious/noThenProperty: the stub stands in for an awaitable Drizzle query.
      then: (resolve: (rows: unknown[]) => unknown, reject: (error: unknown) => unknown) =>
        Promise.resolve(result.rows).then(resolve, reject),
    };
    return chain;
  };
  const execute = (query: SQL) => {
    executed.push(query);
    return Promise.resolve(result.rows);
  };
  return { dbAdmin: { select, execute } };
});

import {
  countUnsureDateMembers,
  getEventDailyPresence,
  getEventSapDayTotals,
  listEventBuildWeekRoster,
  listEventStrikeCrewRoster,
  listHeadcountEventRoster,
  listUnsureDateMembers,
  type UnsureDateScope,
} from "./event-logistics";

const dialect = new PgDialect();
const render = (fragment: SQL | undefined) => {
  if (!fragment) throw new Error("expected a SQL fragment");
  return dialect.sqlToQuery(fragment);
};

function lastQuery(): RecordedQuery {
  const query = recorded.at(-1);
  if (!query) throw new Error("no query recorded");
  return query;
}

beforeEach(() => {
  recorded.length = 0;
  executed.length = 0;
  result.rows = [];
});

describe("listEventBuildWeekRoster", () => {
  it("returns the rows in the build-week table shape", async () => {
    const rows = [{ id: "p1", name: "Ada", email: "ada@example.com", role: "member", buildArrivalDate: "2026-08-20" }];
    result.rows = rows;

    await expect(listEventBuildWeekRoster("org-1", "event-1")).resolves.toEqual(rows);
    expect(Object.keys(lastQuery().fields)).toEqual(["id", "name", "email", "role", "buildArrivalDate"]);
  });

  it("keeps confirmed + attending participants in the build window of this org's event", async () => {
    await listEventBuildWeekRoster("org-1", "event-1");
    const where = render(lastQuery().where);

    expect(where.sql).toContain('"event_participations"."org_id" = $1');
    expect(where.sql).toContain('"event_participations"."event_id" = $2');
    expect(where.sql).toContain('"event_participations"."status" = $3');
    expect(where.sql).toContain('"event_participations"."attendance_response" = $4');
    expect(where.sql).toContain(
      '("camp_participation_details"."is_build_crew" = $5 or "event_participations"."arrival_date" < "events"."start_date")',
    );
    expect(where.params).toEqual(["org-1", "event-1", "confirmed", "attending", true]);
  });

  it("falls back to the participation arrival date when there is no build arrival answer", async () => {
    await listEventBuildWeekRoster("org-1", "event-1");
    const date = lastQuery().fields.buildArrivalDate as SQL;

    expect(render(date).sql).toBe(
      'coalesce("camp_participation_details"."build_arrival_date", "event_participations"."arrival_date")',
    );
  });
});

describe("listEventStrikeCrewRoster", () => {
  it("returns the rows in the strike-crew table shape", async () => {
    const rows = [{ id: "p2", name: "Bo", email: null, role: "admin", departureDate: "2026-09-08" }];
    result.rows = rows;

    await expect(listEventStrikeCrewRoster("org-1", "event-1")).resolves.toEqual(rows);
    expect(Object.keys(lastQuery().fields)).toEqual(["id", "name", "email", "role", "departureDate"]);
  });

  it("keeps confirmed + attending participants in the strike window of this org's event", async () => {
    await listEventStrikeCrewRoster("org-1", "event-1");
    const where = render(lastQuery().where);

    expect(where.sql).toContain('"event_participations"."attendance_response" = $4');
    expect(where.sql).toContain(
      '("camp_participation_details"."is_strike_crew" = $5 or "event_participations"."departure_date" > "events"."end_date")',
    );
    expect(where.params).toEqual(["org-1", "event-1", "confirmed", "attending", true]);
  });
});

describe("roster joins", () => {
  it.each([
    ["build", listEventBuildWeekRoster],
    ["strike", listEventStrikeCrewRoster],
  ])("scopes every %s join to the organization and the event", async (_label, list) => {
    await list("org-1", "event-1");
    const [eventJoin, detailJoin, profileJoin] = lastQuery().joins;

    expect(eventJoin?.kind).toBe("inner");
    expect(render(eventJoin?.on).sql).toBe(
      '("events"."id" = "event_participations"."event_id" and "events"."org_id" = "event_participations"."org_id")',
    );
    // Left join, as in the count views: a participant without a detail row can still qualify by date.
    expect(detailJoin?.kind).toBe("left");
    expect(render(detailJoin?.on).sql).toBe(
      '("camp_participation_details"."participation_id" = "event_participations"."id" and ' +
        '"camp_participation_details"."org_id" = "event_participations"."org_id" and ' +
        '"camp_participation_details"."event_id" = "event_participations"."event_id")',
    );
    expect(profileJoin?.kind).toBe("inner");
    const profile = render(profileJoin?.on);
    expect(profile.sql).toBe('("profiles"."id" = "event_participations"."profile_id" and "profiles"."org_id" = $1)');
    expect(profile.params).toEqual(["org-1"]);
  });
});

describe("getEventSapDayTotals", () => {
  it("sums the event's day allocations within the organization", async () => {
    result.rows = [{ dayCount: 3, totalSlots: 14 }];

    await expect(getEventSapDayTotals("org-1", "event-1")).resolves.toEqual({ dayCount: 3, totalSlots: 14 });
    const where = render(lastQuery().where);
    expect(where.sql).toBe('("sap_day_allocations"."org_id" = $1 and "sap_day_allocations"."event_id" = $2)');
    expect(where.params).toEqual(["org-1", "event-1"]);
    expect(render(lastQuery().fields.totalSlots as SQL).sql).toBe(
      'coalesce(sum("sap_day_allocations"."slots_available"), 0)::int',
    );
  });

  it("returns zeros when the query yields no row", async () => {
    result.rows = [];

    await expect(getEventSapDayTotals("org-1", "event-1")).resolves.toEqual({ dayCount: 0, totalSlots: 0 });
  });
});

describe("listHeadcountEventRoster", () => {
  it("reads one event's confirmed + attending participants, org-scoped, with no role filter", async () => {
    await listHeadcountEventRoster("org-1", "event-a");
    const where = render(lastQuery().where);

    expect(where.sql).toContain('"event_participations"."org_id" = $1');
    expect(where.sql).toContain('"event_participations"."event_id" = $2');
    expect(where.params).toEqual(["org-1", "event-a", "confirmed", "attending"]);
    expect(where.sql).not.toContain('"role"');

    const [profileJoin, detailJoin] = lastQuery().joins;
    expect(profileJoin?.kind).toBe("inner");
    expect(render(profileJoin?.on).params).toEqual(["org-1"]);
    expect(detailJoin?.kind).toBe("left");
    expect(render(detailJoin?.on).sql).toContain(
      '"camp_participation_details"."event_id" = "event_participations"."event_id"',
    );
  });

  it("takes the event dietary answer, else the profile answer", async () => {
    await listHeadcountEventRoster("org-1", "event-a");

    expect(render(lastQuery().fields.dietaryRestrictions as SQL).sql).toBe(
      'coalesce("event_participations"."dietary_restrictions", "profiles"."dietary_restrictions")',
    );
  });
});

describe("getEventDailyPresence", () => {
  it("returns one row per day of the window", async () => {
    const rows = [{ dateValue: "2030-08-20", totalPresent: 2, vegans: 1, vegetarians: 0, glutenFree: 0 }];
    result.rows = rows;

    await expect(getEventDailyPresence("org-1", "event-a", "2030-08-20", "2030-09-09")).resolves.toEqual(rows);
  });

  it("counts this org's confirmed + attending participants present on each day of [from, to]", async () => {
    await getEventDailyPresence("org-1", "event-a", "2030-08-20", "2030-09-09");
    const [query] = executed;
    const { sql, params } = render(query);
    const flat = sql.replace(/\s+/g, " ");

    expect(flat).toContain("generate_series($1::date, $2::date, interval '1 day')");
    expect(flat).toContain('"event_participations"."org_id" = $3');
    expect(flat).toContain('"event_participations"."event_id" = $4');
    expect(flat).toContain(`"event_participations"."status" = 'confirmed'`);
    expect(flat).toContain(`"event_participations"."attendance_response" = 'attending'`);
    expect(flat).toContain('"event_participations"."arrival_date" <= day.date_value');
    expect(flat).toContain('"event_participations"."departure_date" >= day.date_value');
    expect(flat).toContain('"profiles"."org_id" = $5');
    expect(flat).toContain(
      'coalesce("event_participations"."dietary_restrictions", "profiles"."dietary_restrictions")',
    );
    expect(params).toEqual(["2030-08-20", "2030-09-09", "org-1", "event-a", "org-1"]);
  });
});

const EVENT_SCOPE: UnsureDateScope = { kind: "event", event: { id: "event-a" } };
const ANNUAL_SCOPE: UnsureDateScope = { kind: "annual", year: 2026 };

describe("listUnsureDateMembers", () => {
  it("reads the selected event's confirmed + attending participations with a missing date", async () => {
    result.rows = [
      {
        id: "p-1",
        email: "a@example.com",
        firstName: "Ann",
        name: "Ann A",
        arrivalDate: null,
        departureDate: "2026-09-01",
      },
    ];

    await expect(listUnsureDateMembers("org-1", EVENT_SCOPE)).resolves.toEqual([
      {
        id: "p-1",
        email: "a@example.com",
        first_name: "Ann",
        name: "Ann A",
        arrival_date: null,
        departure_date: "2026-09-01",
      },
    ]);
    const where = render(lastQuery().where);
    expect(where.sql).toContain(
      '("event_participations"."arrival_date" is null or "event_participations"."departure_date" is null)',
    );
    expect(where.params).toEqual(["org-1", "event-a", "confirmed", "attending"]);
    // The event population is the confirmed participants: no role filter, no camp-year read.
    expect(where.sql).not.toContain('"role"');
    expect(where.sql).not.toContain("member_camp_years");
    expect(render(lastQuery().joins[0]?.on).params).toEqual(["org-1"]);
  });

  it("keeps the annual path on member_camp_years for the scope year with the camp-role filter", async () => {
    await listUnsureDateMembers("org-1", ANNUAL_SCOPE);
    const where = render(lastQuery().where);

    expect(where.sql).toContain('"member_camp_years"."year" = $2');
    expect(where.sql).toContain('"profiles"."role" in ($4, $5, $6)');
    expect(where.params).toEqual(["org-1", 2026, "attending", "member", "admin", "super_admin"]);
    expect(render(lastQuery().joins[0]?.on).params).toEqual(["org-1"]);
  });
});

describe("countUnsureDateMembers", () => {
  it.each([
    ["event", EVENT_SCOPE],
    ["annual", ANNUAL_SCOPE],
  ] as const)("counts with the same %s filter as the list", async (_label, scope) => {
    result.rows = [{ count: 3 }];
    await expect(countUnsureDateMembers("org-1", scope)).resolves.toBe(3);
    const count = recorded[0];
    await listUnsureDateMembers("org-1", scope);
    const list = recorded[1];

    expect(render(count?.where)).toEqual(render(list?.where));
    expect(render(count?.joins[0]?.on)).toEqual(render(list?.joins[0]?.on));
  });

  it("returns 0 when the count query returns no row", async () => {
    await expect(countUnsureDateMembers("org-1", ANNUAL_SCOPE)).resolves.toBe(0);
  });
});
