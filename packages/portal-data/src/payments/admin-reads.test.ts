import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ select: vi.fn(), annualStatus: vi.fn(), eventStatus: vi.fn(), eventLines: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: m.select } }));
vi.mock("@playa-os/db", () => ({
  getAnnualPaymentStatus: m.annualStatus,
  getEventUserPaymentStatus: m.eventStatus,
  listEventDuesPayments: m.eventLines,
}));
vi.mock("../givebutter/credentials", () => ({ getGivebutterSecrets: vi.fn() }));
vi.mock("../givebutter/verify-refund", () => ({ requireVerifiedGivebutterRefund: vi.fn() }));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: vi.fn() }));
vi.mock("../email/client", () => ({ sendEmail: vi.fn() }));
vi.mock("../notifications/push", () => ({ sendPush: vi.fn() }));
const activeCampYear = vi.hoisted(() => vi.fn());
vi.mock("../queries/active-year", () => ({ getActiveCampYear: activeCampYear }));

const { exportMonarchPayments, getAdminPaymentSummary } = await import("./admin");

function query(rows: unknown[]) {
  const c = {
    from: vi.fn(),
    leftJoin: vi.fn(),
    innerJoin: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
    // biome-ignore lint/suspicious/noThenProperty: Drizzle query is thenable
    then: (resolve: (rows: unknown[]) => void) => resolve(rows),
  };
  for (const fn of [c.from, c.leftJoin, c.innerJoin, c.where, c.orderBy]) fn.mockReturnValue(c);
  return c;
}
const dialect = new PgDialect();
const whereOf = (q: ReturnType<typeof query>) => dialect.sqlToQuery(q.where.mock.calls[0][0]);

const statusRows = [
  { amountOwed: "500", amountPaid: "500", balance: "0", paymentStatus: "paid" },
  { amountOwed: "500", amountPaid: "200", balance: "300", paymentStatus: "partial" },
  { amountOwed: null, amountPaid: "0", balance: "0", paymentStatus: "unpaid" },
];
const expectedSummary = {
  totalUsers: 3,
  totalOwed: 1000,
  totalPaid: 700,
  totalBalance: 300,
  paidCount: 1,
  partialCount: 1,
  unpaidCount: 1,
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe("getAdminPaymentSummary", () => {
  it("totals the requested year's ledger on the annual path, not the active-year view", async () => {
    m.annualStatus.mockResolvedValue(statusRows);
    await expect(getAdminPaymentSummary("org", { year: 2026 })).resolves.toEqual(expectedSummary);
    expect(m.annualStatus).toHaveBeenCalledWith("org", 2026);
    expect(m.select).not.toHaveBeenCalled();
    expect(m.eventStatus).not.toHaveBeenCalled();
    expect(activeCampYear).not.toHaveBeenCalled();
  });

  it("totals the event's participants from event_user_payment_status on the event path", async () => {
    m.eventStatus.mockResolvedValue(statusRows);
    await expect(getAdminPaymentSummary("org", { year: 2027, eventId: "event-1" })).resolves.toEqual(expectedSummary);
    expect(m.eventStatus).toHaveBeenCalledWith("org", "event-1");
    expect(m.annualStatus).not.toHaveBeenCalled();
    expect(m.select).not.toHaveBeenCalled();
  });
});

describe("exportMonarchPayments", () => {
  it("exports succeeded payments from January 1 of the resolved year on the annual path", async () => {
    const payments = query([{ amount: "100", date: "2026-03-04T00:00:00Z", merchant: "Ana", categoryUserId: "u1" }]);
    const fees = query([{ userId: "u1", name: "Full Member" }]);
    m.select.mockReturnValueOnce(payments).mockReturnValueOnce(fees);
    const { csv } = await exportMonarchPayments("org", { year: 2026 }, { to: "2026-12-31" });
    expect(whereOf(payments).params).toEqual(["org", "succeeded", "2026-01-01", "2026-12-31T23:59:59.999Z"]);
    expect(whereOf(fees).params).toEqual(["org", 2026]);
    expect(csv).toBe('﻿Date,Merchant,Category,Amount\n2026-03-04,"Ana","Full Member",100.00');
    expect(activeCampYear).not.toHaveBeenCalled();
  });

  it("exports the event's succeeded dues lines at line totals, merchant from the payment's payer, within the sent dates", async () => {
    const line = { paymentStatus: "succeeded", paidByName: null };
    m.eventLines.mockResolvedValue([
      // Cy paid Bo's dues: the merchant is the payment root's payer, not the line's beneficiary.
      { ...line, paymentId: "pay-2", userId: "u2", name: "Bo", total: "40", paymentDate: "2027-05-02T10:00:00Z" },
      { ...line, paymentId: "pay-1", userId: "u1", name: "Ana", total: "60", paymentDate: "2027-05-01T10:00:00Z" },
      // No payment-root payer: the line's recorded payer, never the beneficiary, else Unknown.
      {
        ...line,
        paymentId: "pay-7",
        userId: "u2",
        name: "Bo",
        paidByName: "Dee",
        total: "3",
        paymentDate: "2027-05-03T09:00:00Z",
      },
      { ...line, paymentId: "pay-3", userId: "u1", name: "Ana", total: "8", paymentDate: "2027-05-03T10:00:00Z" },
      {
        ...line,
        paymentId: "pay-4",
        userId: "u1",
        name: "Ana",
        total: "9",
        paymentStatus: "pending",
        paymentDate: "2027-05-01T10:00:00Z",
      },
      { ...line, paymentId: "pay-5", userId: "u1", name: "Ana", total: "7", paymentDate: "2027-04-30T10:00:00Z" },
      { ...line, paymentId: "pay-6", userId: "u1", name: "Ana", total: "5", paymentDate: null },
    ]);
    const fees = query([{ userId: "u2", name: "Event Tier" }]);
    const payers = query([
      { id: "pay-1", name: "Ana" },
      { id: "pay-2", name: "Cy" },
    ]);
    m.select.mockReturnValueOnce(fees).mockReturnValueOnce(payers);
    const { csv } = await exportMonarchPayments("org", { year: 2027, eventId: "event-1" }, { from: "2027-05-01" });
    expect(m.eventLines).toHaveBeenCalledWith("org", "event-1");
    const fee = whereOf(fees);
    expect(fee.sql).toContain('"fee_assignments"."event_id"');
    expect(fee.params).toEqual(["org", "event-1"]);
    // Only the kept lines' payments are looked up, scoped to the org.
    expect(whereOf(payers).params).toEqual(["org", "pay-1", "pay-2", "pay-7", "pay-3"]);
    expect(csv.split("\n")).toEqual([
      "\uFEFFDate,Merchant,Category,Amount",
      '2027-05-01,"Ana","Camp Dues",60.00',
      '2027-05-02,"Cy","Event Tier",40.00',
      '2027-05-03,"Dee","Event Tier",3.00',
      '2027-05-03,"Unknown","Camp Dues",8.00',
    ]);
  });
});
