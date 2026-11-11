import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ select: vi.fn(), refunds: vi.fn(), paid: vi.fn(), stats: vi.fn(), summary: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: m.select } }));
vi.mock("@playa-os/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/db")>()),
  listDuesSummary: m.summary,
}));
vi.mock("./admin", () => ({ getUnmatchedRefunds: m.refunds }));
vi.mock("./succeeded-payments", () => ({ tryUsersWithSucceededPayment: m.paid }));
vi.mock("../scholarships/admin-read", () => ({ getScholarshipStats: m.stats }));
const { getAdminPaymentsPage, getAdminScholarshipsPage } = await import("./admin-pages");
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
beforeEach(() => {
  vi.resetAllMocks();
  m.refunds.mockResolvedValue([]);
  m.summary.mockResolvedValue([]);
  m.paid.mockResolvedValue({ users: new Set(), errorMessage: null });
  m.stats.mockResolvedValue({ totalAssigned: 0, totalUsed: 0, totalExpired: 0, totalAmount: 0, usedAmount: 0 });
});
it("scopes finance joins and requested ledger year, with no refund roster when inbox is empty", async () => {
  const transactions = query([
    {
      id: "dues",
      amount: "125.50",
      date: null,
      createdAt: "2027-08-01",
      memberName: null,
      memberEmail: null,
      paymentMethod: null,
      status: null,
    },
  ]);
  const members = query([
    { id: "active", status: "active", name: "A", email: "a@example.test" },
    { id: "inactive", status: "inactive", name: "I", email: "i@example.test" },
  ]);
  m.select.mockReturnValueOnce(transactions).mockReturnValueOnce(members);
  const result = await getAdminPaymentsPage("org", { year: 2027 });
  expect(result).toMatchObject({ year: 2027, eventId: null });
  expect(m.summary).toHaveBeenCalledWith("org", { year: 2027 });
  expect(result.transactions[0]).toMatchObject({ amount: 125.5, date: "2027-08-01", memberName: "Unknown" });
  expect(result.membersForRefund).toEqual([]);
  expect(result.membersForPayment).toHaveLength(1);
  const dialect = new PgDialect();
  expect(dialect.sqlToQuery(transactions.where.mock.calls[0][0]).params).toEqual(expect.arrayContaining(["org", 2027]));
  for (const [, condition] of transactions.leftJoin.mock.calls)
    expect(dialect.sqlToQuery(condition).params).toContain("org");
});
it("reads an event's dues lines and tier totals and offers only its participants for payment", async () => {
  const transactions = query([]);
  const members = query([
    { id: "participant", status: "active", name: "P", email: "p@example.test" },
    { id: "outsider", status: "active", name: "O", email: "o@example.test" },
  ]);
  const participants = query([{ id: "participant" }]);
  m.select.mockReturnValueOnce(transactions).mockReturnValueOnce(members).mockReturnValueOnce(participants);
  m.summary.mockResolvedValue([
    { duesType: "base_dues", displayName: "Base", paymentCount: 2, totalCollected: "500" },
    { duesType: "other", displayName: "Other", paymentCount: 1, totalCollected: "5" },
  ]);
  const result = await getAdminPaymentsPage("org", { year: 2027, eventId: "event-1" });
  const dialect = new PgDialect();
  const where = dialect.sqlToQuery(transactions.where.mock.calls[0][0]);
  expect(where.sql).toContain('"dues_payments"."event_id"');
  expect(where.params).toEqual(["org", "event-1", "other"]);
  expect(dialect.sqlToQuery(participants.where.mock.calls[0][0]).params).toEqual(["org", "event-1"]);
  expect(m.summary).toHaveBeenCalledWith("org", { eventId: "event-1" });
  expect(result).toMatchObject({ year: 2027, eventId: "event-1" });
  expect(result.typeBreakdown).toEqual([{ duesType: "base_dues", type: "Base", count: 2, total: 500 }]);
  expect(result.membersForPayment.map((row) => row.id)).toEqual(["participant"]);
});
it("excludes scholarship holders by source user ID and preserves degraded payment lookup", async () => {
  m.select
    .mockReturnValueOnce(query([{ id: "scholarship", userId: "member", status: "assigned", profile: null }]))
    .mockReturnValueOnce(query([{ id: "member" }, { id: "other" }]))
    .mockReturnValueOnce(query([]));
  m.paid.mockResolvedValue({ users: new Set(), errorMessage: "Payments unavailable" });
  const result = await getAdminScholarshipsPage("org", { year: 2027 });
  const dialect = new PgDialect();
  const scholarshipWhere = dialect.sqlToQuery(m.select.mock.results[0].value.where.mock.calls[0][0]).sql;
  const discountWhere = dialect.sqlToQuery(m.select.mock.results[2].value.where.mock.calls[0][0]).sql;
  expect(scholarshipWhere).toContain('"scholarships"."event_id" is null');
  expect(discountWhere).toContain('"dues_payments"."event_id" is null');
  expect(result).toMatchObject({ year: 2027, eventId: null });
  expect(m.stats).toHaveBeenCalledWith("org", { year: 2027 });
  expect(result.availableMembers).toEqual([{ id: "other" }]);
  expect(result.paymentLookupErrorMessage).toBe("Payments unavailable");
  expect(m.paid).toHaveBeenCalledWith(expect.anything(), ["member"], "org");
});

it("filters event scholarships and applied event discounts by event identity", async () => {
  const scholarshipRows = query([{ id: "event-scholarship", userId: "member", status: "assigned", profile: null }]);
  const members = query([{ id: "member" }]);
  const discounts = query([]);
  m.select.mockReturnValueOnce(scholarshipRows).mockReturnValueOnce(members).mockReturnValueOnce(discounts);
  const result = await getAdminScholarshipsPage("org", { year: 2027, eventId: "event-1" });
  const dialect = new PgDialect();
  expect(result).toMatchObject({ year: 2027, eventId: "event-1" });
  expect(m.stats).toHaveBeenCalledWith("org", { year: 2027, eventId: "event-1" });
  expect(result.scholarships).toHaveLength(1);
  expect(dialect.sqlToQuery(scholarshipRows.where.mock.calls[0][0]).sql).not.toContain('"scholarships"."year"');
  expect(dialect.sqlToQuery(scholarshipRows.where.mock.calls[0][0]).params).toContain("event-1");
  expect(dialect.sqlToQuery(discounts.where.mock.calls[0][0]).params).toContain("event-1");
  expect(members.innerJoin).toHaveBeenCalled();
  expect(dialect.sqlToQuery(members.innerJoin.mock.calls[0][1]).params).toEqual(
    expect.arrayContaining(["org", "event-1"]),
  );
});
