import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  queries: [] as Array<{ from: unknown; joins: Array<{ table: unknown; on: unknown }>; where: unknown }>,
  rows: new Map<unknown, unknown[]>(),
}));

vi.mock("@playa-os/db/client", () => {
  const select = () => {
    const query = { from: undefined as unknown, joins: [] as Array<{ table: unknown; on: unknown }>, where: undefined };
    const builder = {
      from(table: unknown) {
        query.from = table;
        return builder;
      },
      innerJoin(table: unknown, on: unknown) {
        query.joins.push({ table, on });
        return builder;
      },
      where(condition: unknown) {
        query.where = condition as undefined;
        state.queries.push(query);
        return Promise.resolve(state.rows.get(query.from) ?? []);
      },
    };
    return builder;
  };
  return { dbAdmin: { select } };
});

const { eventParticipations, memberCampYears, profiles, shelterAssignments, shelters } = await import(
  "@playa-os/db/schema"
);
const { PgDialect } = await import("drizzle-orm/pg-core");
const { getShiftPlannerData } = await import("./planner");

const dialect = new PgDialect();
const render = (condition: unknown) => dialect.sqlToQuery(condition as SQL);
const queryFrom = (table: unknown) => {
  const query = state.queries.find((entry) => entry.from === table);
  if (!query) throw new Error("query not issued");
  return query;
};

const ORG = "org-1";
const EVENT_A = "event-a";
const EVENT_B = "event-b";

beforeEach(() => {
  state.queries = [];
  state.rows = new Map();
});

describe("getShiftPlannerData", () => {
  it("event path: confirmed attending participants with participation travel dates", async () => {
    state.rows.set(profiles, [
      {
        id: "p1",
        name: "",
        email: null,
        dietaryRestrictions: null,
        shiftCapabilities: null,
        arrivalDate: "2027-08-25",
        departureDate: "2027-09-02",
      },
    ]);
    state.rows.set(shelters, [{ id: "s1", name: "", shelterType: "tent" }]);
    state.rows.set(shelterAssignments, [{ memberId: "p1", shelterId: "s1" }]);

    const result = await getShiftPlannerData(ORG, { year: 2027, eventId: EVENT_A });

    expect(result).toEqual({
      year: 2027,
      eventId: EVENT_A,
      shelters: [{ id: "s1", name: "Unnamed shelter", shelterType: "tent" }],
      members: [
        {
          id: "p1",
          name: "Unknown",
          email: null,
          dietaryRestrictions: null,
          shiftCapabilities: null,
          arrivalDate: "2027-08-25",
          departureDate: "2027-09-02",
          shelters: [{ id: "s1", name: "Unnamed shelter", shelterType: "tent" }],
        },
      ],
    });
    const members = queryFrom(profiles);
    expect(members.joins[0]?.table).toBe(eventParticipations);
    expect(render(members.joins[0]?.on).params).toEqual([ORG, EVENT_A]);
    const where = render(members.where);
    expect(where.params).toEqual(expect.arrayContaining(["confirmed", "not_attending"]));
    expect(where.sql).toContain('"event_participations"."attendance_response" is null');
    expect(state.queries.some((entry) => entry.from === memberCampYears)).toBe(false);
  });

  it("event path keys shelters and assignments on event_id, never the year", async () => {
    await getShiftPlannerData(ORG, { year: 2027, eventId: EVENT_A });

    const shelterWhere = render(queryFrom(shelters).where);
    expect(shelterWhere.params).toEqual([ORG, EVENT_A]);
    expect(shelterWhere.sql).not.toContain('"year"');
    const assignmentWhere = render(queryFrom(shelterAssignments).where);
    expect(assignmentWhere.params).toEqual([ORG, EVENT_A, ORG, EVENT_A]);
    expect(assignmentWhere.sql).toContain('"shelter_assignments"."event_id" = ');
  });

  it("annual path: year's untagged shelters and assignments, travel dates from member_camp_years", async () => {
    state.rows.set(profiles, [
      { id: "p1", name: "Ana", email: "a@x.test", dietaryRestrictions: null, shiftCapabilities: null },
      { id: "p2", name: "Bo", email: null, dietaryRestrictions: null, shiftCapabilities: null },
    ]);
    state.rows.set(memberCampYears, [{ userId: "p1", arrivalDate: "2026-08-24", departureDate: null }]);

    const result = await getShiftPlannerData(ORG, { year: 2026 });

    expect(result.year).toBe(2026);
    expect(result.eventId).toBeNull();
    expect(result.members.map(({ id, arrivalDate }) => ({ id, arrivalDate }))).toEqual([
      { id: "p1", arrivalDate: "2026-08-24" },
      { id: "p2", arrivalDate: null },
    ]);
    expect(queryFrom(profiles).joins).toEqual([]);
    expect(render(queryFrom(memberCampYears).where).params).toEqual([ORG, 2026]);
    const shelterWhere = render(queryFrom(shelters).where);
    expect(shelterWhere.params).toEqual([ORG, 2026]);
    expect(shelterWhere.sql).toContain('"shelters"."event_id" is null');
    const assignmentWhere = render(queryFrom(shelterAssignments).where);
    expect(assignmentWhere.sql).toContain('"shelter_assignments"."event_id" is null');
    expect(assignmentWhere.params).toEqual([ORG, ORG, 2026]);
  });

  it("two same-year events never share shelter or member reads", async () => {
    await getShiftPlannerData(ORG, { year: 2027, eventId: EVENT_A });
    const first = state.queries.map((query) => render(query.where).params);
    state.queries = [];
    await getShiftPlannerData(ORG, { year: 2027, eventId: EVENT_B });
    const second = state.queries.map((query) => render(query.where).params);

    expect(first.flat()).not.toContain(EVENT_B);
    expect(second.flat()).not.toContain(EVENT_A);
    expect(render(queryFrom(shelters).where).params).toEqual([ORG, EVENT_B]);
  });

  it("treats an empty eventId as the annual path", async () => {
    const result = await getShiftPlannerData(ORG, { year: 2026, eventId: "" });
    expect(result.eventId).toBeNull();
    expect(render(queryFrom(shelters).where).params).toEqual([ORG, 2026]);
  });
});
