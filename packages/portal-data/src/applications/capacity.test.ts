import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const select = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select } }));

import { PgDialect } from "drizzle-orm/pg-core";

import { getApplicationCapacityForOrg, getApprovedApplicationCount, getCampCapacity } from "./capacity";

describe("application capacity", () => {
  beforeEach(() => {
    vi.stubEnv("CAMP_CAPACITY", "0");
    select.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("treats invalid capacity configuration as unlimited", () => {
    vi.stubEnv("CAMP_CAPACITY", "not-a-number");

    expect(getCampCapacity()).toBe(0);
  });

  it("does not query approved applications when capacity is unlimited", async () => {
    await expect(getApplicationCapacityForOrg("org-1", { select } as never, { year: 2026 })).resolves.toEqual({
      atCapacity: false,
      current: 0,
      limit: 0,
    });
    expect(select).not.toHaveBeenCalled();
  });

  describe("scope (ADR-132)", () => {
    function countWhere(scope: { year: number; eventId?: string }) {
      let where: unknown;
      const chain = {
        from: () => chain,
        where: (condition: unknown) => {
          where = condition;
          return Promise.resolve([{ count: 4 }]);
        },
      };
      select.mockReturnValue(chain);
      return getApprovedApplicationCount("org-1", { select } as never, scope).then((count) => {
        const query = new PgDialect().sqlToQuery(where as Parameters<PgDialect["sqlToQuery"]>[0]);
        return { count, sql: query.sql, params: query.params };
      });
    }

    it("counts one event's approved applications by event id, not by year", async () => {
      const { count, sql, params } = await countWhere({ year: 2026, eventId: "event-a" });
      expect(count).toBe(4);
      expect(sql).toContain('"event_id"');
      expect(sql).not.toContain('"year"');
      expect(params).toEqual(["org-1", "event-a", "approved"]);
    });

    it("counts only a year's annual (event_id IS NULL) approved applications on the annual path", async () => {
      const { sql, params } = await countWhere({ year: 2024 });
      expect(sql).toContain('"year"');
      // Event-owned applications keep their year; counting them would inflate the annual cap.
      expect(sql).toContain('"event_id" is null');
      expect(params).toEqual(["org-1", 2024, "approved"]);
    });
  });
});
