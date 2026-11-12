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
    await listBikeInterestForEvent("org-1", "event-1", 2027);
    const profilesOn = render(mocks.joinOn[0]);
    expect(profilesOn.sql).toContain('"profiles"."id" = "event_participations"."profile_id"');
    expect(profilesOn.params).toEqual(["org-1"]);
    const detailsOn = render(mocks.joinOn[1]);
    expect(detailsOn.sql).toContain('"camp_participation_details"."participation_id" = "event_participations"."id"');
    expect(detailsOn.params).toEqual(["event-1", "org-1"]);
  });

  it("scopes the WHERE to the org and event and drops declined, cancelled and not-attending rows", async () => {
    await listBikeInterestForEvent("org-1", "event-1", 2027);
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

  it("maps rows to the BikeInterestRow shape, keeping a participant with no answer anywhere", async () => {
    mocks.rows = [
      {
        userId: "p1",
        wantsBikeRental: null,
        bikeTypePreference: null,
        detailsUpdatedAt: null,
        yearWantsBikeRental: null,
        yearBikeTypePreference: null,
        yearUpdatedAt: null,
        mainEventId: null,
        arrivalDate: "2027-08-29",
        name: "Grace Hopper",
        email: null,
      },
    ];
    await expect(listBikeInterestForEvent("org-1", "event-1", 2027)).resolves.toEqual([
      {
        userId: "p1",
        wantsBikeRental: null,
        bikeTypePreference: null,
        arrivalDate: "2027-08-29",
        profiles: { name: "Grace Hopper", email: null },
      },
    ]);
  });

  describe("member_camp_years fallback (interim, playa-0i3qp.24)", () => {
    const OLD = "2027-05-01T00:00:00+00:00";
    const NEW = "2027-06-01T00:00:00+00:00";
    const base = {
      userId: "p1",
      arrivalDate: "2027-08-29",
      name: "Ada",
      email: null,
      mainEventId: "event-1",
      yearWantsBikeRental: true,
      yearBikeTypePreference: "ebike",
    };
    const answer = async (row: Record<string, unknown>) => {
      mocks.rows = [{ ...base, ...row }];
      const [result] = await listBikeInterestForEvent("org-1", "event-1", 2027);
      return { wantsBikeRental: result?.wantsBikeRental, bikeTypePreference: result?.bikeTypePreference };
    };

    it("identifies the main event by its legacy camp-year row, scoped to the org", async () => {
      await listBikeInterestForEvent("org-1", "event-1", 2027);
      const mainOn = render(mocks.joinOn[2]);
      expect(mainOn.sql).toContain('"legacy_camp_year_details"."org_id" = $1');
      expect(mainOn.sql).toContain('"legacy_camp_year_details"."event_id" = $2');
      expect(mainOn.sql).toContain('"legacy_camp_year_details"."source_year" = $3');
      expect(mainOn.params).toEqual(["org-1", "event-1", 2027, "org-1", "event-1", 2027]);
    });

    it("falls back only when the event is the year's sole camp-year mapping (playa-0i3qp.11.101)", async () => {
      await listBikeInterestForEvent("org-1", "event-1", 2027);
      expect(render(mocks.joinOn[2]).sql).toContain("lcy_other.event_id <> lcy.event_id");
    });

    it("joins the member's row for the scope year, scoped to the org", async () => {
      await listBikeInterestForEvent("org-1", "event-1", 2027);
      const yearOn = render(mocks.joinOn[3]);
      expect(yearOn.sql).toContain('"member_camp_years"."user_id" = "event_participations"."profile_id"');
      expect(yearOn.sql).toContain('"member_camp_years"."org_id" = $1');
      expect(yearOn.sql).toContain('"member_camp_years"."year" = $2');
      expect(yearOn.params).toEqual(["org-1", 2027]);
    });

    it("excludes another org's rows by binding only the caller's orgId", async () => {
      await listBikeInterestForEvent("org-b", "event-1", 2027);
      expect(render(mocks.joinOn[0]).params).toEqual(["org-b"]);
      expect(render(mocks.joinOn[2]).params).toEqual(["org-b", "event-1", 2027, "org-b", "event-1", 2027]);
      expect(render(mocks.joinOn[3]).params).toEqual(["org-b", 2027]);
    });

    it("uses the year row when the event details have no answer", async () => {
      await expect(
        answer({ wantsBikeRental: null, bikeTypePreference: null, detailsUpdatedAt: null }),
      ).resolves.toEqual({ wantsBikeRental: true, bikeTypePreference: "ebike" });
    });

    it("uses the year row when it is newer than the details row", async () => {
      await expect(
        answer({ wantsBikeRental: false, bikeTypePreference: null, detailsUpdatedAt: OLD, yearUpdatedAt: NEW }),
      ).resolves.toEqual({ wantsBikeRental: true, bikeTypePreference: "ebike" });
    });

    it("keeps the details answer when it is newer than the year row", async () => {
      await expect(
        answer({ wantsBikeRental: false, bikeTypePreference: null, detailsUpdatedAt: NEW, yearUpdatedAt: OLD }),
      ).resolves.toEqual({ wantsBikeRental: false, bikeTypePreference: null });
    });

    it("keeps the details answer on a timestamp tie", async () => {
      await expect(
        answer({ wantsBikeRental: false, bikeTypePreference: null, detailsUpdatedAt: NEW, yearUpdatedAt: NEW }),
      ).resolves.toEqual({ wantsBikeRental: false, bikeTypePreference: null });
    });

    it("gives a secondary event in the same year no fallback", async () => {
      await expect(
        answer({
          mainEventId: null,
          wantsBikeRental: null,
          bikeTypePreference: null,
          detailsUpdatedAt: null,
          yearUpdatedAt: NEW,
        }),
      ).resolves.toEqual({ wantsBikeRental: null, bikeTypePreference: null });
    });
  });
});
