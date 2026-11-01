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

import { eventShiftCoverageSummary } from "../schema/views";
import {
  getEventKitchenAllergyAlerts,
  getEventRvAmperageTotals,
  getEventShelterTypeDistribution,
  getEventShiftCoverageSummary,
  getEventTshirtSizeTotals,
} from "./event-reports";

async function expectEventScope(runQuery: (orgId: string, eventId: string) => Promise<unknown>, viewName: string) {
  testDb.clearWhere();
  await runQuery("org-1", "event-1");
  const condition = testDb.getWhere();
  if (!condition) throw new Error("Expected explicit org and event filters");
  const query = new PgDialect().sqlToQuery(condition);
  expect(query.sql).toContain(`"${viewName}"."org_id"`);
  expect(query.sql).toContain(`"${viewName}"."event_id"`);
  expect(query.params).toEqual(["org-1", "event-1"]);
}

describe("event report queries", () => {
  beforeEach(() => testDb.clearWhere());

  it("scopes shift coverage to both the organization and event", async () => {
    const row = { orgId: "org-1", eventId: "event-1", scheduledShifts: 2 };
    testDb.rows.splice(0, testDb.rows.length, row);

    await expect(getEventShiftCoverageSummary("org-1", "event-1")).resolves.toBe(row);
    const condition = testDb.getWhere();
    if (!condition) throw new Error("Expected explicit org and event filters");
    const query = new PgDialect().sqlToQuery(condition);
    expect(query.sql).toContain('"event_shift_coverage_summary"."org_id"');
    expect(query.sql).toContain('"event_shift_coverage_summary"."event_id"');
    expect(query.params).toEqual(["org-1", "event-1"]);
    expect(eventShiftCoverageSummary).toBeDefined();
  });

  it.each([
    ["event_rv_amperage_totals", getEventRvAmperageTotals],
    ["event_shelter_type_distribution", getEventShelterTypeDistribution],
    ["event_kitchen_allergy_alerts", getEventKitchenAllergyAlerts],
    ["event_tshirt_size_totals", getEventTshirtSizeTotals],
  ])("scopes %s to both the organization and event", async (viewName, runQuery) => {
    await expectEventScope(runQuery, viewName);
  });
});
