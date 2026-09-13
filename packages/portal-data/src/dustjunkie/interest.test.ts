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
          return {
            where: (w: unknown) => {
              mocks.where.push(w);
              return Promise.resolve(mocks.rows);
            },
          };
        },
      }),
    }),
  },
}));

import { listBikeInterestForYear } from "./interest";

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
