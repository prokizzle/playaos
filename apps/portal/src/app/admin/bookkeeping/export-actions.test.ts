import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  ledger: vi.fn(),
  /** Each `dbAdmin.query.<table>.findMany` call, by table, and the rows each table returns. */
  calls: new Map<string, { where?: unknown }>(),
  rows: new Map<string, unknown[]>(),
}));

vi.mock("@playa-os/db", () => ({ getCampYearLedger: h.ledger }));
vi.mock("@playa-os/db/client", () => {
  const query = new Proxy(
    {},
    {
      get: (_target, table: string) => ({
        findMany: async (args: { where?: unknown }) => {
          h.calls.set(table, args);
          return h.rows.get(table) ?? [];
        },
      }),
    },
  );
  const chain = { from: () => chain, innerJoin: () => chain, where: async () => [] };
  return { dbAdmin: { query, select: () => chain } };
});
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: vi.fn().mockResolvedValue(true) }));
vi.mock("@playa-os/portal-data/config/camp", () => ({ getCampFeatures: vi.fn(() => ({ offersMeals: false })) }));

import { getYearExportData } from "./export-actions";

const line = (description: string, eventId: string | null, total: string, collected: boolean) => ({
  id: description,
  userId: null,
  eventId,
  description,
  duesType: "base_dues",
  total,
  createdAt: "2026-04-01T00:00:00Z",
  refunded: !collected,
  collected,
});

const budget = (description: string, eventId: string | null, estimatedAmount: string, actualAmount: string | null) => ({
  id: description,
  eventId,
  category: "other",
  description,
  estimatedAmount,
  actualAmount,
  notes: null,
});

function ledger(duesLines: ReturnType<typeof line>[]) {
  return {
    events: [{ id: "event-1", name: "Burn" }],
    duesLines,
    budgetLines: [budget("Storage", null, "1000.00", "400.00"), budget("Shade", "event-1", "500.00", null)],
    vendorPayments: [
      { id: "vp1", eventId: null, vendorId: "v1", amount: "70.00", description: null, status: "paid", paidDate: null },
      {
        id: "vp2",
        eventId: "event-1",
        vendorId: "v2",
        amount: "30.00",
        description: null,
        status: "paid",
        paidDate: null,
      },
      {
        id: "vp3",
        eventId: "event-1",
        vendorId: "v2",
        amount: "15.00",
        description: null,
        status: "pending",
        paidDate: null,
      },
    ],
    vendors: [
      { id: "v1", name: "Year vendor", serviceType: "other", contactName: null, contactEmail: null, vendorType: null },
      { id: "v2", name: "Event vendor", serviceType: "other", contactName: null, contactEmail: null, vendorType: null },
    ],
  };
}

beforeEach(() => {
  h.calls.clear();
  h.rows.clear();
  h.ledger.mockReset();
  h.ledger.mockResolvedValue(
    ledger([line("Annual dues", null, "100.00", true), line("Burn dues", "event-1", "300.00", true)]),
  );
});

it("exports annual and event dues lines and counts both in revenue (playa-0i3qp.11.3.23)", async () => {
  const tabs = await getYearExportData("org-1", 2026);

  expect(h.ledger).toHaveBeenCalledWith("org-1", 2026);
  const summary = tabs.find((tab) => tab.name === "Summary");
  expect(summary?.rows).toContainEqual(["Dues Revenue", 400]);
  const dues = tabs.find((tab) => tab.name === "Dues Transactions");
  expect(dues?.rows.map((row) => [row[2], row[3], row[7]])).toEqual([
    ["Annual", "Annual dues", "Yes"],
    ["Burn", "Burn dues", "Yes"],
  ]);
});

it("lists an uncounted line but leaves it out of revenue, as the summary cards do", async () => {
  h.ledger.mockResolvedValue(
    ledger([line("Annual dues", null, "100.00", true), line("Burn refund", "event-1", "25.00", false)]),
  );
  const tabs = await getYearExportData("org-1", 2026);

  expect(tabs.find((tab) => tab.name === "Summary")?.rows).toContainEqual(["Dues Revenue", 100]);
  const refund = tabs.find((tab) => tab.name === "Dues Transactions")?.rows[1];
  expect([refund?.[6], refund?.[7]]).toEqual(["Yes", "No"]);
});

it("totals budget and vendor payments over annual and event rows (playa-0i3qp.11.3.23)", async () => {
  const tabs = await getYearExportData("org-1", 2026);
  const summary = tabs.find((tab) => tab.name === "Summary")?.rows;

  expect(summary).toContainEqual(["Budget (Estimated)", 1500]);
  expect(summary).toContainEqual(["Budget (Actual)", 400]);
  expect(summary).toContainEqual(["Vendor Payments", 100]);
  expect(summary).toContainEqual(["Vendors", 2]);
  expect(tabs.find((tab) => tab.name === "Budget")?.rows.map((row) => [row[0], row[2]])).toEqual([
    ["Annual", "Storage"],
    ["Burn", "Shade"],
  ]);
  expect(tabs.find((tab) => tab.name === "Vendor Payments")?.rows.map((row) => [row[0], row[1]])).toEqual([
    ["Year vendor", "Annual"],
    ["Event vendor", "Burn"],
    ["Event vendor", "Burn"],
  ]);
});

/** A table read's `where`, rendered as the SQL and parameters Postgres would receive. */
function whereOf(table: string) {
  const where = h.calls.get(table)?.where as SQL | undefined;
  if (!where) throw new Error(`${table} was not read`);
  return new PgDialect().sqlToQuery(where);
}

const EVENT_TABLES = ["feeTiers", "scholarships", "shelters", "shifts", "tasks", "menuItems"] as const;

it.each(EVENT_TABLES)(
  "reads %s as the year's annual rows plus the rows of its events (playa-0i3qp.11.3.23)",
  async (table) => {
    const { getCampFeatures } = await import("@playa-os/portal-data/config/camp");
    vi.mocked(getCampFeatures).mockReturnValueOnce({ offersMeals: true } as ReturnType<typeof getCampFeatures>);
    await getYearExportData("org-1", 2026);

    const { sql, params } = whereOf(table);
    expect(sql).toMatch(/"year" = \$\d+ and "[a-z_]+"\."event_id" is null\) or "[a-z_]+"\."event_id" in \(\$\d+\)/);
    expect(params).toEqual(expect.arrayContaining(["org-1", 2026, "event-1"]));
  },
);

it("reads only annual rows when the camp year has no event", async () => {
  h.ledger.mockResolvedValue({ ...ledger([]), events: [] });
  await getYearExportData("org-1", 2026);

  const { sql, params } = whereOf("shifts");
  expect(sql).toMatch(/"year" = \$\d+ and "shifts"\."event_id" is null/);
  expect(sql).not.toMatch(/ in \(/);
  expect(params).toEqual(["org-1", 2026]);
});

it("keeps inventory year-keyed: it has no event", async () => {
  await getYearExportData("org-1", 2026);

  const { sql } = whereOf("inventoryItems");
  expect(sql).not.toMatch(/event_id/);
});

it("labels each event-aware tab's rows Annual or by their event", async () => {
  h.rows.set("shifts", [
    {
      id: "s1",
      eventId: null,
      shiftTypeId: null,
      shiftDate: "2026-08-01",
      startTime: null,
      endTime: null,
      maxSlots: 4,
    },
    {
      id: "s2",
      eventId: "event-1",
      shiftTypeId: null,
      shiftDate: "2026-08-02",
      startTime: null,
      endTime: null,
      maxSlots: 2,
    },
  ]);
  h.rows.set("scholarships", [
    { eventId: "event-1", userId: null, discountAmount: "50.00", reason: null, status: "approved", createdAt: null },
  ]);
  h.rows.set("tasks", [
    { eventId: null, title: "Pack", phase: null, team: null, dueDate: null, isSafetyCritical: false },
  ]);
  const tabs = await getYearExportData("org-1", 2026);

  expect(tabs.find((tab) => tab.name === "Shifts")?.rows.map((row) => [row[0], row[1]])).toEqual([
    ["Annual", "2026-08-01"],
    ["Burn", "2026-08-02"],
  ]);
  expect(tabs.find((tab) => tab.name === "Scholarships")?.rows[0]?.[0]).toBe("Burn");
  expect(tabs.find((tab) => tab.name === "Summary")?.rows).toContainEqual(["Scholarships", 1]);
  expect(tabs.find((tab) => tab.name === "Tasks")?.rows[0]?.slice(0, 2)).toEqual(["Annual", "Pack"]);
});
