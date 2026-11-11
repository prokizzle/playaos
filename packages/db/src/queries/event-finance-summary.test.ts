import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const testDb = vi.hoisted(() => {
  const fixtures = new Map<object, unknown[]>();
  const scopes: { view: object; condition: SQL }[] = [];

  return {
    select: () => {
      let view: object | undefined;
      const query = {
        from: (source: object) => {
          view = source;
          return query;
        },
        innerJoin: () => query,
        where: (condition: SQL) => {
          if (!view) throw new Error("Expected a report view before where()");
          scopes.push({ view, condition });
          const rows = Promise.resolve(fixtures.get(view) ?? []);
          return Object.assign(rows, { groupBy: () => rows });
        },
      };
      return query;
    },
    setRows: (view: object, rows: unknown[]) => fixtures.set(view, rows),
    scopes,
    clear: () => {
      fixtures.clear();
      scopes.splice(0, scopes.length);
    },
  };
});

vi.mock("../client", () => ({ dbAdmin: { select: testDb.select } }));

import { duesPayments } from "../schema/payments";
import {
  eventBudgetTotals,
  eventDuesSummary,
  eventParticipationSummary,
  eventVendorPaymentSummary,
} from "../schema/views";
import { getEventFinanceSummary } from "./event-finance-summary";

describe("event finance summary query", () => {
  beforeEach(() => testDb.clear());

  it("composes the selected event's finance totals and participation counts", async () => {
    testDb.setRows(eventDuesSummary, [{ duesCollected: "125.50" }]);
    // Three dues lines on two payments: the count is of payments, not lines.
    testDb.setRows(duesPayments, [{ eventId: "event-1", paymentIds: ["pay-1", "pay-2"] }]);
    testDb.setRows(eventBudgetTotals, [{ budgeted: "900.00", spent: "245.25", budgetRemaining: "654.75" }]);
    testDb.setRows(eventVendorPaymentSummary, [
      { vendorsWithPayments: 2, vendorPaid: "150.00", vendorOutstanding: "75.00" },
    ]);
    testDb.setRows(eventParticipationSummary, [{ confirmedParticipants: 8, attendingParticipants: 6 }]);

    await expect(getEventFinanceSummary("org-1", "event-1")).resolves.toEqual({
      orgId: "org-1",
      eventId: "event-1",
      duesCollected: "125.50",
      duesPaymentCount: 2,
      budgeted: "900.00",
      spent: "245.25",
      budgetRemaining: "654.75",
      vendorsWithPayments: 2,
      vendorPaid: "150.00",
      vendorOutstanding: "75.00",
      confirmedParticipants: 8,
      attendingParticipants: 6,
    });

    expect(testDb.scopes).toHaveLength(5);
    const paymentScope = testDb.scopes.find(({ view }) => view === duesPayments);
    const paymentQuery = new PgDialect().sqlToQuery(paymentScope?.condition as SQL);
    expect(paymentQuery.sql).toContain('"dues_payments"."event_id" in');
    expect(paymentQuery.params.slice(0, 2)).toEqual(["org-1", "event-1"]);
    for (const { view, condition } of testDb.scopes.filter(({ view }) => view !== duesPayments)) {
      const { sql: querySql, params } = new PgDialect().sqlToQuery(condition);
      expect(querySql).toContain('"org_id"');
      expect(querySql).toContain('"event_id"');
      expect(params).toEqual(["org-1", "event-1"]);
      expect([eventDuesSummary, eventBudgetTotals, eventVendorPaymentSummary, eventParticipationSummary]).toContain(
        view,
      );
    }
  });

  it("returns undefined when the selected event does not exist in the organization", async () => {
    testDb.setRows(eventBudgetTotals, []);
    testDb.setRows(eventParticipationSummary, []);

    await expect(getEventFinanceSummary("org-1", "missing-event")).resolves.toBeUndefined();
  });

  it("uses the selected event ID for same-year festival totals", async () => {
    testDb.setRows(eventDuesSummary, [{ duesCollected: "40.00" }]);
    testDb.setRows(eventBudgetTotals, [{ budgeted: "500.00", spent: "40.00", budgetRemaining: "460.00" }]);
    testDb.setRows(eventVendorPaymentSummary, [
      { vendorsWithPayments: 1, vendorPaid: "20.00", vendorOutstanding: "5.00" },
    ]);
    testDb.setRows(eventParticipationSummary, [{ confirmedParticipants: 3, attendingParticipants: 2 }]);

    const summary = await getEventFinanceSummary("org-1", "regional-event");

    expect(summary).toMatchObject({ eventId: "regional-event", duesCollected: "40.00", budgeted: "500.00" });
    expect(testDb.scopes).toHaveLength(5);
    for (const { condition } of testDb.scopes.filter(({ view }) => view !== duesPayments)) {
      expect(new PgDialect().sqlToQuery(condition).params).toEqual(["org-1", "regional-event"]);
    }
  });
});
