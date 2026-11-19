import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ where: vi.fn(), join: vi.fn(), limit: vi.fn() }));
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

import { getApplicationWorkflowOptions } from "./workflow-options";

beforeEach(() => {
  vi.clearAllMocks();
});

it("scopes selectors and workload joins to the authenticated camp and data year", async () => {
  await getApplicationWorkflowOptions("org", { year: 2027 }, { q: "Alice", excludeUserId: "applicant" });
  const dialect = new PgDialect();
  for (const [condition] of mocks.where.mock.calls) {
    expect(dialect.sqlToQuery(condition).params).toContain("org");
  }
  const join = dialect.sqlToQuery(mocks.join.mock.calls[0][0]);
  expect(join.params).toEqual(["org", 2027]);
  const referrer = dialect.sqlToQuery(mocks.where.mock.calls[2][0]);
  expect(referrer.params).toContain("applicant");
  // ADR-130: referrer names match accent-insensitively and fuzzily, not by raw ILIKE.
  expect(referrer.params).toContain("Alice");
  expect(referrer.sql).toContain("public.immutable_unaccent");
  expect(referrer.sql).toContain("public.word_similarity");
  expect(referrer.sql).not.toContain("ilike");
  expect(mocks.limit).toHaveBeenCalledWith(8);
});

it("does not run referrer search for short queries", async () => {
  const result = await getApplicationWorkflowOptions("org", { year: 2027 }, { q: " x " });
  expect(result.referrers).toEqual([]);
  expect(mocks.where).toHaveBeenCalledTimes(2);
});

it("counts workload for the caller's event when one is selected (playa-0i3qp.11.5.8)", async () => {
  await getApplicationWorkflowOptions("org", { year: 2027, eventId: "event-1" }, {});
  const join = new PgDialect().sqlToQuery(mocks.join.mock.calls[0][0]);
  expect(join.params).toEqual(["org", "event-1"]);
});

it("counts an event's applications whose stored year differs from the event's start year", async () => {
  // An event mapped from camp year 2026 but starting in 2027 resolves year 2027 from ?eventId=,
  // while its applications keep year 2026. The year must not filter the event branch.
  await getApplicationWorkflowOptions("org", { year: 2027, eventId: "event-1" }, {});
  const join = new PgDialect().sqlToQuery(mocks.join.mock.calls[0][0]);
  expect(join.params).not.toContain(2027);
  expect(join.sql).not.toMatch(/"applications"\."year"/);
  expect(join.sql).toMatch(/"applications"\."event_id" = \$\d+/);
});
