import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ where: vi.fn(), join: vi.fn(), limit: vi.fn(), activeYear: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => {
      const result = Promise.resolve([]);
      const chain = Object.assign(result, {
        from: () => chain,
        where: (condition: unknown) => {
          mocks.where(condition);
          return chain;
        },
        leftJoin: (_table: unknown, condition: unknown) => {
          mocks.join(condition);
          return chain;
        },
        groupBy: () => chain,
        orderBy: () => chain,
        limit: (limit: number) => {
          mocks.limit(limit);
          return chain;
        },
      });
      return chain;
    },
  },
}));
vi.mock("../queries/active-year", () => ({ getActiveCampYear: mocks.activeYear }));

import { getApplicationWorkflowOptions } from "./workflow-options";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.activeYear.mockResolvedValue(2027);
});

it("scopes selectors and workload joins to the authenticated camp and data year", async () => {
  await getApplicationWorkflowOptions("org", { q: "Alice", excludeUserId: "applicant" });
  const dialect = new PgDialect();
  for (const [condition] of mocks.where.mock.calls) {
    expect(dialect.sqlToQuery(condition).params).toContain("org");
  }
  const join = dialect.sqlToQuery(mocks.join.mock.calls[0][0]);
  expect(join.params).toEqual(["org", 2027]);
  const referrer = dialect.sqlToQuery(mocks.where.mock.calls[2][0]);
  expect(referrer.params).toContain("applicant");
  expect(referrer.params).toContain("%Alice%");
  expect(mocks.limit).toHaveBeenCalledWith(8);
});

it("does not run referrer search for short queries", async () => {
  const result = await getApplicationWorkflowOptions("org", { q: " x " });
  expect(result.referrers).toEqual([]);
  expect(mocks.where).toHaveBeenCalledTimes(2);
});
