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
  eventBuildWeekHeadcount,
  eventBuildWeekTasksByDay,
  eventKitchenAllergyAlerts,
  eventLiabilityAlerts,
  eventMobRequiredTasks,
  eventOverdueTasks,
  eventRvAmperageTotals,
  eventSapSummary,
  eventShelterTypeDistribution,
  eventShiftCoverageSummary,
  eventShiftDetails,
  eventShiftEligibilityPool,
  eventShiftGapMembers,
  eventStrikeCrewHeadcount,
  eventTasksByPhase,
  eventTasksByTeam,
  eventTaskTree,
  eventTicketGaps,
  eventTshirtSizeTotals,
  eventUserPaymentBreakdown,
  eventUserPaymentStatus,
  eventUserShiftEligibility,
} from "../schema/views";
import {
  getEventBuildWeekHeadcount,
  getEventBuildWeekTasksByDay,
  getEventKitchenAllergyAlerts,
  getEventLiabilityAlerts,
  getEventMobRequiredTasks,
  getEventOverdueTasks,
  getEventRvAmperageTotals,
  getEventSapSummary,
  getEventShelterTypeDistribution,
  getEventShiftCoverageSummary,
  getEventShiftDetails,
  getEventShiftEligibilityPool,
  getEventShiftGapMembers,
  getEventStrikeCrewHeadcount,
  getEventTasksByPhase,
  getEventTasksByTeam,
  getEventTaskTree,
  getEventTicketGaps,
  getEventTshirtSizeTotals,
  getEventUserPaymentBreakdown,
  getEventUserPaymentStatus,
  getEventUserShiftEligibility,
} from "./event-reports";

async function expectEventScope(
  runQuery: (orgId: string, eventId: string) => Promise<unknown>,
  viewName: string,
  expectedParams = ["org-1", "event-1"],
) {
  testDb.clearWhere();
  await runQuery("org-1", "event-1");
  if (viewName === "get_event_task_tree") {
    const statement = testDb.getExecutedQuery();
    if (!statement) throw new Error("Expected parameterized event task tree query");
    const query = new PgDialect().sqlToQuery(statement);
    expect(query.sql).toContain("public.get_event_task_tree");
    expect(query.params).toEqual(expectedParams);
    return;
  }
  const condition = testDb.getWhere();
  if (!condition) throw new Error("Expected explicit org and event filters");
  const query = new PgDialect().sqlToQuery(condition);
  expect(query.sql).toContain(`"${viewName}"."org_id"`);
  expect(query.sql).toContain(`"${viewName}"."event_id"`);
  expect(query.params).toEqual(expectedParams);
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
    ["event_shift_gap_members", getEventShiftGapMembers],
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
    ["event_ticket_gaps", getEventTicketGaps],
    ["event_user_payment_breakdown", getEventUserPaymentBreakdown],
    ["event_user_payment_status", getEventUserPaymentStatus],
    ["event_sap_summary", getEventSapSummary],
    ["event_build_week_headcount", getEventBuildWeekHeadcount],
    ["event_strike_crew_headcount", getEventStrikeCrewHeadcount],
  ])("scopes %s to both the organization and event", async (viewName, runQuery) => {
    await expectEventScope(runQuery, viewName);
  });

  it("filters eligibility reads to one shift or one participant", async () => {
    await expectEventScope(
      (orgId, eventId) => getEventShiftEligibilityPool(orgId, eventId, "shift-1"),
      "event_shift_eligibility_pool",
      ["org-1", "event-1", "shift-1"],
    );
    await expectEventScope(
      (orgId, eventId) => getEventUserShiftEligibility(orgId, eventId, "profile-1"),
      "event_user_shift_eligibility",
      ["org-1", "event-1", "profile-1"],
    );
  });

  it("declares every report projection", () => {
    expect([
      eventRvAmperageTotals,
      eventShelterTypeDistribution,
      eventKitchenAllergyAlerts,
      eventLiabilityAlerts,
      eventTshirtSizeTotals,
      eventShiftDetails,
      eventShiftEligibilityPool,
      eventUserShiftEligibility,
      eventShiftGapMembers,
      eventBuildWeekTasksByDay,
      eventMobRequiredTasks,
      eventOverdueTasks,
      eventTaskTree,
      eventTasksByPhase,
      eventTasksByTeam,
      eventTicketGaps,
      eventUserPaymentBreakdown,
      eventUserPaymentStatus,
      eventSapSummary,
      eventBuildWeekHeadcount,
      eventStrikeCrewHeadcount,
    ]).toBeDefined();
  });
});
