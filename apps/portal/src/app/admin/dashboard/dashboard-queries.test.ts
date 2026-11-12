import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

const h = vi.hoisted(() => ({
  getEventParticipationSummary: vi.fn(),
  countAnnualUnpaidBaseDues: vi.fn(),
  queries: [] as { table: string; joins: string[]; wheres: unknown[] }[],
  results: [] as unknown[][],
}));

vi.mock("@playa-os/db", () => ({
  getEventParticipationSummary: h.getEventParticipationSummary,
  countAnnualUnpaidBaseDues: h.countAnnualUnpaidBaseDues,
}));
vi.mock("@playa-os/db/client", () => {
  function select() {
    const result = h.results.shift() ?? [];
    const query = { table: "", joins: [] as string[], wheres: [] as unknown[] };
    h.queries.push(query);
    const chain = {
      from: (table: unknown) => {
        // Tables carry their name under drizzle:Name; pgViews keep it in their ViewBaseConfig.
        const named = table as Record<symbol, unknown>;
        const view = named[Symbol.for("drizzle:ViewBaseConfig")] as { name?: string } | undefined;
        query.table = String(named[Symbol.for("drizzle:Name")] ?? view?.name ?? "");
        return chain;
      },
      innerJoin: (table: unknown, on: unknown) => {
        query.joins.push(String((table as Record<symbol, unknown>)[Symbol.for("drizzle:Name")] ?? ""));
        query.wheres.push(on);
        return chain;
      },
      where: (where: unknown) => {
        query.wheres.push(where);
        return chain;
      },
      // biome-ignore lint/suspicious/noThenProperty: the Drizzle builder is awaited directly.
      then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve(result).then(resolve),
    };
    return chain;
  }
  return { dbAdmin: { select } };
});

const { scopedCrew, scopedDues } = await import("./dashboard-queries");

function compile(where: unknown) {
  const query = new PgDialect().sqlToQuery(where as SQL);
  return { sql: query.sql.replace(/\s+/g, " "), params: query.params };
}

const EVENT_A = eventScopeFixture({ id: "event-a", name: "Event A" }, 2027);
const ANNUAL = { kind: "annual" as const, year: 2027 };

describe("dashboard scoped counts (ADR-132)", () => {
  beforeEach(() => {
    h.queries.length = 0;
    h.results = [];
    h.getEventParticipationSummary.mockReset();
    h.countAnnualUnpaidBaseDues.mockReset().mockResolvedValue(0);
  });

  it("sums the event's successful, unrefunded dues lines from every payer, never the year views", async () => {
    // A non-participant's paid line is in the dues ledger sum; the participation view only counts unpaid.
    h.results = [[{ total: "1250.50" }], [{ count: 3 }]];

    await expect(scopedDues("org-1", EVENT_A)).resolves.toEqual({ totalCollected: 1250.5, unpaidMembers: 3 });

    expect(h.queries.map((q) => q.table)).toEqual(["dues_payments", "event_user_payment_status"]);
    const [collected, unpaid] = h.queries;
    expect(collected?.joins).toEqual(["payments"]);
    const join = compile(collected?.wheres[0]);
    expect(join.sql).toContain('"payments"."id" = "dues_payments"."payment_id"');
    expect(join.sql).toContain('"payments"."org_id" = "dues_payments"."org_id"');
    const lines = compile(collected?.wheres[1]);
    expect(lines.sql).toContain('"dues_payments"."event_id" = $');
    expect(lines.sql).toContain('"dues_payments"."refunded" = $');
    expect(lines.sql).toContain('"payments"."payment_status" = $');
    expect(lines.sql).toContain('"payments"."refunded_at" is null');
    // No participation filter: a payer without a participation still counts.
    expect(lines.sql).not.toContain("event_participations");
    expect(lines.params).toEqual(["org-1", "event-a", false, "succeeded"]);
    const status = compile(unpaid?.wheres[0]);
    expect(status.sql).toContain('"event_user_payment_status"."event_id" = $');
    expect(status.params).toEqual(["org-1", "event-a"]);
  });

  it("reads zero collected when the event has no dues lines", async () => {
    h.results = [[{ total: null }], [{ count: 0 }]];

    await expect(scopedDues("org-1", EVENT_A)).resolves.toEqual({ totalCollected: 0, unpaidMembers: 0 });
  });

  it("sums the year's dues summary and counts the year's annual members without base dues (playa-0i3qp.11.123)", async () => {
    h.results = [[{ totalCollected: "1000" }, { totalCollected: 250.5 }]];
    h.countAnnualUnpaidBaseDues.mockResolvedValue(2);

    await expect(scopedDues("org-1", ANNUAL)).resolves.toEqual({ totalCollected: 1250.5, unpaidMembers: 2 });

    expect(h.queries.map((q) => q.table)).toEqual(["dues_summary"]);
    expect(compile(h.queries[0]?.wheres[0]).params).toContain(2027);
    expect(h.countAnnualUnpaidBaseDues).toHaveBeenCalledWith("org-1", 2027);
  });

  it("counts the event's crew and attending participants from its participation summary", async () => {
    h.getEventParticipationSummary.mockResolvedValue({
      attendingParticipants: 17,
      confirmedBuildCrew: 9,
      confirmedStrikeCrew: 11,
    });

    await expect(scopedCrew("org-1", EVENT_A)).resolves.toEqual({
      confirmedBuildWeek: 9,
      strikeCrewCount: 11,
      attending: 17,
    });

    expect(h.getEventParticipationSummary).toHaveBeenCalledWith("org-1", "event-a");
    expect(h.queries).toHaveLength(0);
  });

  it("reads zero for an event with no participation yet", async () => {
    h.getEventParticipationSummary.mockResolvedValue(undefined);

    await expect(scopedCrew("org-1", EVENT_A)).resolves.toEqual({
      confirmedBuildWeek: 0,
      strikeCrewCount: 0,
      attending: 0,
    });
  });

  it("keeps the annual crew on member camp years, with no attending figure", async () => {
    h.results = [[{ count: 2 }], [{ count: 3 }]];

    await expect(scopedCrew("org-1", ANNUAL)).resolves.toEqual({
      confirmedBuildWeek: 2,
      strikeCrewCount: 3,
      attending: null,
    });

    expect(h.queries.map((q) => q.table)).toEqual(["member_camp_years", "member_camp_years"]);
    expect(h.getEventParticipationSummary).not.toHaveBeenCalled();
  });
});
