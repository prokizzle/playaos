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
  };
  return { rows, query, getWhere: () => whereCondition, clearWhere: () => (whereCondition = undefined) };
});

vi.mock("../client", () => ({ dbAdmin: { select: () => testDb.query } }));

import { eventVendorPaymentSummary } from "../schema/views";
import { getEventVendorPaymentSummary } from "./vendors";

describe("event vendor payment report query", () => {
  beforeEach(() => testDb.clearWhere());

  it("scopes liabilities to the selected organization and event", async () => {
    const row = { orgId: "org-1", eventId: "event-1", vendorId: "vendor-1", totalPayments: 2 };
    testDb.rows.splice(0, testDb.rows.length, row);

    await expect(getEventVendorPaymentSummary("org-1", "event-1")).resolves.toEqual([row]);
    const condition = testDb.getWhere();
    if (!condition) throw new Error("Expected explicit org and event filters");
    const query = new PgDialect().sqlToQuery(condition);
    expect(query.sql).toContain('"event_vendor_payment_summary"."org_id"');
    expect(query.sql).toContain('"event_vendor_payment_summary"."event_id"');
    expect(query.params).toEqual(["org-1", "event-1"]);
    expect(eventVendorPaymentSummary).toBeDefined();
  });
});
