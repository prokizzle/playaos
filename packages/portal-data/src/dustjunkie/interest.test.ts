import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rows: [] as unknown[],
  joinOn: [] as unknown[],
  where: [] as unknown[],
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        innerJoin: (_table: unknown, on: unknown) => {
          mocks.joinOn.push(on);
          const where = (w: unknown) => {
            mocks.where.push(w);
            return Promise.resolve(mocks.rows);
          };
          const chain = {
            where,
            leftJoin: (_table: unknown, leftOn: unknown) => {
              mocks.joinOn.push(leftOn);
              return chain;
            },
          };
          return chain;
        },
      }),
    }),
  },
}));

import { listBikeInterestForEvent, listBikeInterestForYear } from "./interest";

const dialect = new PgDialect();
const render = (fragment: unknown) => dialect.sqlToQuery(fragment as SQL);

beforeEach(() => {
  mocks.rows = [];
  mocks.joinOn.length = 0;
  mocks.where.length = 0;
});

describe("listBikeInterestForYear", () => {
  it("scopes the profiles JOIN to the org", async () => {
    await listBikeInterestForYear("org-1", 2026);
    const on = render(mocks.joinOn[0]);
    expect(on.sql).toContain('"profiles"."id" = "member_camp_years"."user_id"');
    expect(on.sql).toContain('"profiles"."org_id" = $1');
    expect(on.params).toEqual(["org-1"]);
  });

  it("scopes the WHERE to the org and year", async () => {
    await listBikeInterestForYear("org-1", 2026);
    const where = render(mocks.where[0]);
    expect(where.sql).toContain('"member_camp_years"."org_id" = $1');
    expect(where.sql).toContain('"member_camp_years"."year" = $2');
    expect(where.params.slice(0, 2)).toEqual(["org-1", 2026]);
  });

  it("excludes declined members but keeps members who have not answered", async () => {
    await listBikeInterestForYear("org-1", 2026);
    const where = render(mocks.where[0]);
    expect(where.sql).toContain(
      '("member_camp_years"."attendance_response" is null or "member_camp_years"."attendance_response" <> $3)',
    );
    expect(where.params[2]).toBe("not_attending");
  });

  it("uses only the given orgId in both the join and the where", async () => {
    await listBikeInterestForYear("org-b", 2025);
    expect(render(mocks.joinOn[0]).params).toEqual(["org-b"]);
    expect(render(mocks.where[0]).params).toEqual(["org-b", 2025, "not_attending"]);
  });

  it("maps rows to the BikeInterestRow shape", async () => {
    mocks.rows = [
      {
        userId: "u1",
        wantsBikeRental: true,
        bikeTypePreference: "ebike",
        arrivalDate: "2026-08-24",
        name: "Ada Lovelace",
        email: "ada@example.com",
      },
    ];
    await expect(listBikeInterestForYear("org-1", 2026)).resolves.toEqual([
      {
        userId: "u1",
        wantsBikeRental: true,
        bikeTypePreference: "ebike",
        arrivalDate: "2026-08-24",
        profiles: { name: "Ada Lovelace", email: "ada@example.com" },
      },
    ]);
  });
});

describe("listBikeInterestForEvent (ADR-132)", () => {
  it("scopes both joins to the org, and the details join to the event", async () => {
    await listBikeInterestForEvent("org-1", "event-1");
    const profilesOn = render(mocks.joinOn[0]);
    expect(profilesOn.sql).toContain('"profiles"."id" = "event_participations"."profile_id"');
    expect(profilesOn.params).toEqual(["org-1"]);
    const detailsOn = render(mocks.joinOn[1]);
    expect(detailsOn.sql).toContain('"camp_participation_details"."participation_id" = "event_participations"."id"');
    expect(detailsOn.params).toEqual(["event-1", "org-1"]);
  });

  it("scopes the WHERE to the org and event and drops declined, cancelled and not-attending rows", async () => {
    await listBikeInterestForEvent("org-1", "event-1");
    const where = render(mocks.where[0]);
    expect(where.sql).toContain('"event_participations"."org_id" = $1');
    expect(where.sql).toContain('"event_participations"."event_id" = $2');
    expect(where.sql).toContain('"event_participations"."status" in ($3, $4, $5, $6)');
    expect(where.sql).toContain(
      '("event_participations"."attendance_response" is null or "event_participations"."attendance_response" <> $7)',
    );
    expect(where.params).toEqual([
      "org-1",
      "event-1",
      "pending",
      "confirmed",
      "waitlisted",
      "legacy_unknown",
      "not_attending",
    ]);
  });

  it("maps rows to the BikeInterestRow shape, keeping a participant with no answer", async () => {
    mocks.rows = [
      {
        userId: "p1",
        wantsBikeRental: null,
        bikeTypePreference: null,
        arrivalDate: "2027-08-29",
        name: "Grace Hopper",
        email: null,
      },
    ];
    await expect(listBikeInterestForEvent("org-1", "event-1")).resolves.toEqual([
      {
        userId: "p1",
        wantsBikeRental: null,
        bikeTypePreference: null,
        arrivalDate: "2027-08-29",
        profiles: { name: "Grace Hopper", email: null },
      },
    ]);
  });

  describe("event tables only (playa-0i3qp.25)", () => {
    it("joins profiles and the event's details", async () => {
      await listBikeInterestForEvent("org-1", "event-1");
      const joins = mocks.joinOn.map((fragment) => render(fragment).sql);
      expect(joins.some((sql) => sql.includes('"profiles"."id"'))).toBe(true);
      expect(joins.some((sql) => sql.includes('"camp_participation_details"'))).toBe(true);
    });

    it("never reads member_camp_years or the legacy camp-year mapping", async () => {
      await listBikeInterestForEvent("org-1", "event-1");
      const sql = [...mocks.joinOn, ...mocks.where].map((fragment) => render(fragment).sql).join(" ");
      expect(sql).not.toContain("member_camp_years");
      expect(sql).not.toContain("legacy_camp_year_details");
    });

    it("returns the details answer as stored", async () => {
      mocks.rows = [
        {
          userId: "p1",
          wantsBikeRental: false,
          bikeTypePreference: null,
          arrivalDate: "2027-08-29",
          name: "Ada",
          email: null,
        },
      ];
      const [result] = await listBikeInterestForEvent("org-1", "event-1");
      expect(result).toMatchObject({ wantsBikeRental: false, bikeTypePreference: null });
    });

    it("excludes another org's rows by binding only the caller's orgId", async () => {
      await listBikeInterestForEvent("org-b", "event-1");
      expect(render(mocks.joinOn[0]).params).toEqual(["org-b"]);
      expect(render(mocks.joinOn[1]).params).toEqual(["event-1", "org-b"]);
      expect(render(mocks.where[0]).params.slice(0, 2)).toEqual(["org-b", "event-1"]);
    });
  });
});
