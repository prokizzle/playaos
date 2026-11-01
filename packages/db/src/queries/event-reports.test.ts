import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const testDb = vi.hoisted(() => {
  const rows: unknown[] = [];
  let whereCondition: SQL | undefined;
  let executedQuery: SQL | undefined;
  const query = {
    from: () => query,
    where: (condition: SQL) => {
      whereCondition = condition;
      return query;
    },
    orderBy: () => Promise.resolve(rows),
    limit: () => Promise.resolve(rows),
  };
  const execute = (statement: SQL) => {
    executedQuery = statement;
    return Promise.resolve(rows);
  };
  return {
    rows,
    query,
    execute,
    getWhere: () => whereCondition,
    getExecutedQuery: () => executedQuery,
    clearWhere: () => {
      whereCondition = undefined;
      executedQuery = undefined;
    },
  };
});

vi.mock("../client", () => ({ dbAdmin: { select: () => testDb.query, execute: testDb.execute } }));

import {
  eventBuildWeekTasksByDay,
  eventKitchenAllergyAlerts,
  eventLiabilityAlerts,
  eventMobRequiredTasks,
  eventOverdueTasks,
  eventRvAmperageTotals,
  eventShelterTypeDistribution,
  eventShiftCoverageSummary,
  eventShiftDetails,
  eventTasksByPhase,
  eventTasksByTeam,
  eventTaskTree,
  eventTshirtSizeTotals,
} from "../schema/views";
import {
  getEventBuildWeekTasksByDay,
  getEventKitchenAllergyAlerts,
  getEventLiabilityAlerts,
  getEventMobRequiredTasks,
  getEventOverdueTasks,
  getEventRvAmperageTotals,
  getEventShelterTypeDistribution,
  getEventShiftCoverageSummary,
  getEventShiftDetails,
  getEventTasksByPhase,
  getEventTasksByTeam,
  getEventTaskTree,
  getEventTshirtSizeTotals,
} from "./event-reports";

async function expectEventScope(runQuery: (orgId: string, eventId: string) => Promise<unknown>, viewName: string) {
  testDb.clearWhere();
  await runQuery("org-1", "event-1");
  if (viewName === "get_event_task_tree") {
    const statement = testDb.getExecutedQuery();
    if (!statement) throw new Error("Expected parameterized event task tree query");
    const query = new PgDialect().sqlToQuery(statement);
    expect(query.sql).toContain("public.get_event_task_tree");
    expect(query.params).toEqual(["org-1", "event-1"]);
    return;
  }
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
    ["event_shift_details", getEventShiftDetails],
    ["event_rv_amperage_totals", getEventRvAmperageTotals],
    ["event_shelter_type_distribution", getEventShelterTypeDistribution],
    ["event_kitchen_allergy_alerts", getEventKitchenAllergyAlerts],
    ["event_liability_alerts", getEventLiabilityAlerts],
    ["event_tshirt_size_totals", getEventTshirtSizeTotals],
    ["event_build_week_tasks_by_day", getEventBuildWeekTasksByDay],
    ["event_mob_required_tasks", getEventMobRequiredTasks],
    ["event_overdue_tasks", getEventOverdueTasks],
    ["get_event_task_tree", getEventTaskTree],
    ["event_tasks_by_phase", getEventTasksByPhase],
    ["event_tasks_by_team", getEventTasksByTeam],
  ])("scopes %s to both the organization and event", async (viewName, runQuery) => {
    await expectEventScope(runQuery, viewName);
  });

  it("declares every report projection", () => {
    expect([
      eventRvAmperageTotals,
      eventShelterTypeDistribution,
      eventKitchenAllergyAlerts,
      eventLiabilityAlerts,
      eventTshirtSizeTotals,
      eventShiftDetails,
      eventBuildWeekTasksByDay,
      eventMobRequiredTasks,
      eventOverdueTasks,
      eventTaskTree,
      eventTasksByPhase,
      eventTasksByTeam,
    ]).toBeDefined();
  });
});
