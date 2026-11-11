import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  select: vi.fn(),
  wheres: [] as unknown[],
  campYear: vi.fn(),
  participation: vi.fn(),
  activeYear: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: m.select,
    query: { memberCampYears: { findFirst: m.campYear }, eventParticipations: { findFirst: m.participation } },
  },
}));
vi.mock("../settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.activeYear }));

const { getMemberShiftView } = await import("./member-view");

const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EVENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const dialect = new PgDialect();
const render = (where: unknown) => dialect.sqlToQuery(where as never);

beforeEach(() => {
  vi.resetAllMocks();
  m.wheres = [];
  m.campYear.mockResolvedValue({ arrivalDate: "2026-08-20", departureDate: "2026-09-01" });
  m.participation.mockResolvedValue({
    arrivalDate: "2027-08-25",
    departureDate: "2027-09-02",
    status: "confirmed",
    attendanceResponse: "attending",
  });
  m.select.mockImplementation(() => {
    const chain = {
      from: () => chain,
      innerJoin: () => chain,
      where: (condition: unknown) => {
        m.wheres.push(condition);
        return Promise.resolve([{ shiftId: "shift-1" }]);
      },
    };
    return chain;
  });
});

it("excludes cancelled and waitlisted signups from the member's shifts and coworkers", async () => {
  await getMemberShiftView("org-1", "member-1", { year: 2026 });
  expect(m.wheres).toHaveLength(2);
  for (const where of m.wheres) {
    const { sql } = render(where);
    expect(sql).toContain('"canceled_at" is null');
    expect(sql).toContain('"waitlisted_at" is null');
  }
});

describe("scope", () => {
  it("reads only the event's shifts and the member's participation travel dates on the event path", async () => {
    const view = await getMemberShiftView("org-1", "member-1", { year: 2027, eventId: EVENT_A });
    const signups = render(m.wheres[0]);
    expect(signups.sql).toContain('"shifts"."event_id" = $');
    expect(signups.sql).not.toContain('"shifts"."year"');
    expect(signups.params).toContain(EVENT_A);
    expect(signups.params).not.toContain(EVENT_B);
    expect(m.campYear).not.toHaveBeenCalled();
    expect(view).toMatchObject({
      year: 2027,
      eventId: EVENT_A,
      arrivalDate: "2027-08-25",
      departureDate: "2027-09-02",
    });
    const participation = render(m.participation.mock.calls[0][0].where);
    expect(participation.params).toEqual(["org-1", EVENT_A, "member-1"]);
  });

  it("keeps two same-year events apart", async () => {
    await getMemberShiftView("org-1", "member-1", { year: 2027, eventId: EVENT_A });
    await getMemberShiftView("org-1", "member-1", { year: 2027, eventId: EVENT_B });
    const [first, , second] = m.wheres.map(render);
    expect(first.params).toContain(EVENT_A);
    expect(first.params).not.toContain(EVENT_B);
    expect(second.params).toContain(EVENT_B);
    expect(second.params).not.toContain(EVENT_A);
  });

  it("reads the year's untagged shifts and camp-year travel dates on the annual path", async () => {
    const view = await getMemberShiftView("org-1", "member-1", { year: 2026 });
    const signups = render(m.wheres[0]);
    expect(signups.sql).toContain('"shifts"."year" = $');
    expect(signups.sql).toContain('"shifts"."event_id" is null');
    expect(signups.params).toContain(2026);
    expect(m.participation).not.toHaveBeenCalled();
    expect(render(m.campYear.mock.calls[0][0].where).params).toEqual(["org-1", "member-1", 2026]);
    expect(view).toMatchObject({ year: 2026, eventId: null, arrivalDate: "2026-08-20" });
  });

  it("never consults the active year or the clock", async () => {
    await getMemberShiftView("org-1", "member-1", { year: 2026 });
    expect(m.activeYear).not.toHaveBeenCalled();
  });

  it("returns null travel dates for a member with no participation row", async () => {
    m.participation.mockResolvedValue(undefined);
    expect(await getMemberShiftView("org-1", "member-1", { year: 2027, eventId: EVENT_A })).toMatchObject({
      arrivalDate: null,
      departureDate: null,
    });
  });
});
