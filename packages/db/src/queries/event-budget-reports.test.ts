import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const testDb = vi.hoisted(() => {
  const rows: unknown[] = [];
  let whereCondition: SQL | undefined;
  const query = {
    from: () => query,
    where: (condition: SQL) => {
      whereCondition = condition;
      return query;
    },
    orderBy: () => Promise.resolve(rows),
    limit: () => Promise.resolve(rows),
  };
  return { rows, query, getWhere: () => whereCondition, clearWhere: () => (whereCondition = undefined) };
});

vi.mock("../client", () => ({ dbAdmin: { select: () => testDb.query } }));

import { eventBudgetSummary, eventBudgetTotals } from "../schema/views";
import { getEventBudgetSummary, getEventBudgetTotals } from "./budget";

describe("event budget report queries", () => {
  beforeEach(() => testDb.clearWhere());

  it("scopes category summaries to the organization and event", async () => {
    const row = { orgId: "org-1", eventId: "event-1", category: "kitchen", totalEstimated: "200" };
    testDb.rows.splice(0, testDb.rows.length, row);

    await expect(getEventBudgetSummary("org-1", "event-1")).resolves.toEqual([row]);
    const condition = testDb.getWhere();
    if (!condition) throw new Error("Expected explicit org and event filters");
    const query = new PgDialect().sqlToQuery(condition);
    expect(query.sql).toContain('"event_budget_summary"."org_id"');
    expect(query.sql).toContain('"event_budget_summary"."event_id"');
    expect(query.params).toEqual(["org-1", "event-1"]);
    expect(eventBudgetSummary).toBeDefined();
  });

  it("scopes total summaries to the organization and event", async () => {
    const row = { orgId: "org-1", eventId: "event-1", totalBudget: "200" };
    testDb.rows.splice(0, testDb.rows.length, row);

    await expect(getEventBudgetTotals("org-1", "event-1")).resolves.toBe(row);
    const condition = testDb.getWhere();
    if (!condition) throw new Error("Expected explicit org and event filters");
    const query = new PgDialect().sqlToQuery(condition);
    expect(query.sql).toContain('"event_budget_totals"."org_id"');
    expect(query.sql).toContain('"event_budget_totals"."event_id"');
    expect(query.params).toEqual(["org-1", "event-1"]);
    expect(eventBudgetTotals).toBeDefined();
  });
});
