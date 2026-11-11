import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ ledger: vi.fn(), findMany: vi.fn(async () => []) }));

vi.mock("@playa-os/db", () => ({ getCampYearLedger: h.ledger }));
vi.mock("@playa-os/db/client", () => {
  const query = new Proxy({}, { get: () => ({ findMany: h.findMany }) });
  const chain = { from: () => chain, innerJoin: () => chain, where: async () => [] };
  return { dbAdmin: { query, select: () => chain } };
});
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: vi.fn().mockResolvedValue(true) }));
vi.mock("@playa-os/portal-data/config/camp", () => ({ getCampFeatures: () => ({ offersMeals: false }) }));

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
