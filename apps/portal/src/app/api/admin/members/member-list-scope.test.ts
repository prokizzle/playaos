import * as schema from "@playa-os/db/schema";
import { profiles } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The admin members list reads attendance and shelters from the scope it rendered
 * (playa-0i3qp.11.2.20, ADR-132): event A's participations and shelters, or the annual year's
 * camp-year rows and event-less shelters.
 */

type SqlArg = Parameters<PgDialect["sqlToQuery"]>[0];

const h = vi.hoisted(() => ({ select: vi.fn(), campYears: vi.fn() }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: h.select, query: { memberCampYears: { findMany: h.campYears } } },
}));

const { attendingProfileIds, memberScopeRows, memberShelterRows, participantCondition } = await import(
  "./member-list-scope"
);

const EVENT = { kind: "event", event: { id: "event-a" }, year: 2031 } as never;
const ANNUAL = { kind: "annual", year: 2031 } as const;

const toQuery = (condition: unknown) => new PgDialect().sqlToQuery(condition as SqlArg);

/** A select chain that records its WHERE and resolves to `rows`. */
function chain(rows: unknown[]) {
  const value = {
    from: vi.fn(),
    leftJoin: vi.fn(),
    innerJoin: vi.fn(),
    where: vi.fn(),
    // biome-ignore lint/suspicious/noThenProperty: Awaitable Drizzle query test double.
    then: (resolve: (r: unknown[]) => void) => resolve(rows),
  };
  for (const method of [value.from, value.leftJoin, value.innerJoin, value.where]) method.mockReturnValue(value);
  return value;
}

beforeEach(() => {
  h.select.mockReset();
  h.campYears.mockReset().mockResolvedValue([]);
});

describe("participantCondition", () => {
  it("limits an event to its visible participants", () => {
    const { sql, params } = toQuery(participantCondition("org-1", EVENT));

    expect(sql).toContain('exists (select 1 from "event_participations"');
    expect(sql).toContain('"event_participations"."profile_id" = "profiles"."id"');
    expect(params).toEqual(["org-1", "event-a", "pending", "confirmed", "waitlisted", "legacy_unknown"]);
  });

  it("keeps event_participations' columns inside the relational profiles.findMany (#2352 review)", () => {
    // The relational builder re-aliases column objects in a raw `where` template to the root table:
    // `event_participations.profile_id` compiled to `"profiles"."profile_id"`, which does not exist.
    const db = drizzle.mock({ schema });
    const { sql } = db.query.profiles
      .findMany({
        columns: { id: true },
        where: and(eq(profiles.orgId, "org-1"), participantCondition("org-1", EVENT)),
      })
      .toSQL();

    expect(sql).toContain('exists (select 1 from "event_participations"');
    expect(sql).toContain('"event_participations"."profile_id" = "profiles"."id"');
    expect(sql).toContain('"event_participations"."event_id" = $');
    expect(sql).not.toMatch(/"profiles"\."(profile_id|event_id)"/);
  });

  it("does not limit the annual path", () => {
    expect(participantCondition("org-1", ANNUAL)).toBeUndefined();
  });
});

describe("attendingProfileIds", () => {
  it("reads event A's attending participations", async () => {
    const select = chain([{ userId: "member-1" }]);
    h.select.mockReturnValue(select);

    expect(await attendingProfileIds("org-1", EVENT)).toEqual(["member-1"]);

    const { sql, params } = toQuery(select.where.mock.calls[0][0]);
    expect(sql).toContain('"event_participations"."attendance_response" = $');
    expect(params).toContain("event-a");
    expect(params).toContain("attending");
    expect(h.campYears).not.toHaveBeenCalled();
  });

  it("reads the annual year's attending camp-year rows", async () => {
    h.campYears.mockResolvedValue([{ userId: "member-2" }]);

    expect(await attendingProfileIds("org-1", ANNUAL)).toEqual(["member-2"]);

    expect(toQuery(h.campYears.mock.calls[0][0].where).params).toEqual([2031, "org-1", "attending"]);
  });
});

describe("memberScopeRows", () => {
  it("reads event A's attendance and shelter wizard state for the listed members", async () => {
    const select = chain([{ userId: "member-1", attendanceResponse: "attending", shelterWizardDone: true }]);
    h.select.mockReturnValue(select);

    const rows = await memberScopeRows("org-1", EVENT, ["member-1"]);

    expect(rows).toEqual([{ userId: "member-1", attendanceResponse: "attending", shelterWizardDone: true }]);
    expect(toQuery(select.where.mock.calls[0][0]).params).toEqual([
      "org-1",
      "event-a",
      "pending",
      "confirmed",
      "waitlisted",
      "legacy_unknown",
      "member-1",
    ]);
  });

  it("reads the annual year's camp-year rows", async () => {
    await memberScopeRows("org-1", ANNUAL, ["member-1"]);

    expect(toQuery(h.campYears.mock.calls[0][0].where).params).toEqual([2031, "org-1", "member-1"]);
  });
});

describe("memberShelterRows", () => {
  it("reads assignments in event A's shelters", async () => {
    const select = chain([]);
    h.select.mockReturnValue(select);

    await memberShelterRows("org-1", EVENT, ["member-1"]);

    const { sql, params } = toQuery(select.where.mock.calls[0][0]);
    expect(sql).toContain('"shelters"."event_id" = $');
    expect(sql).not.toContain('"shelters"."year"');
    expect(params).toContain("event-a");
  });

  it("reads assignments in the annual year's event-less shelters", async () => {
    const select = chain([]);
    h.select.mockReturnValue(select);

    await memberShelterRows("org-1", ANNUAL, ["member-1"]);

    const { sql, params } = toQuery(select.where.mock.calls[0][0]);
    expect(sql).toContain('"shelters"."event_id" is null');
    expect(params).toContain(2031);
  });
});
