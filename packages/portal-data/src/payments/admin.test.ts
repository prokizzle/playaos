import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  profile: vi.fn(),
  payment: vi.fn(),
  transaction: vi.fn(),
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  verify: vi.fn(),
  secrets: vi.fn(),
  tier: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { profiles: { findFirst: m.profile }, payments: { findFirst: m.payment } },
    transaction: m.transaction,
  },
}));
vi.mock("../givebutter/credentials", () => ({ getGivebutterSecrets: m.secrets }));
vi.mock("../givebutter/verify-refund", () => ({ requireVerifiedGivebutterRefund: m.verify }));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: vi.fn() }));
vi.mock("../email/client", () => ({ sendEmail: vi.fn() }));
vi.mock("../notifications/push", () => ({ sendPush: vi.fn() }));
vi.mock("../queries/active-year", () => ({ getActiveCampYear: vi.fn().mockResolvedValue(2027) }));
const { applyAdminPaymentOperation, requireFinanceProfile } = await import("./admin");
const { scholarships } = await import("@playa-os/db/schema");
function query(rows: unknown[]) {
  const c = {
    from: vi.fn(),
    where: vi.fn(),
    for: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn().mockResolvedValue(rows),
    // biome-ignore lint/suspicious/noThenProperty: Drizzle is thenable
    then: (resolve: (v: unknown) => void) => resolve(rows),
  };
  for (const fn of [c.from, c.where, c.for, c.orderBy]) fn.mockReturnValue(c);
  return c;
}
beforeEach(() => {
  vi.resetAllMocks();
  m.profile.mockResolvedValue({ id: "member", role: "member", adminRoles: ["finance"], status: "active" });
  m.transaction.mockImplementation((callback) =>
    callback({
      select: m.select,
      insert: m.insert,
      update: m.update,
      query: { profiles: { findFirst: m.profile }, feeTiers: { findFirst: m.tier } },
    }),
  );
});
it("allows active finance-capable members without requiring broad admin", async () => {
  await expect(requireFinanceProfile("org", "member")).resolves.toBeUndefined();
  const condition = m.profile.mock.calls[0][0].where;
  expect(new PgDialect().sqlToQuery(condition).params).toEqual(expect.arrayContaining(["org", "member"]));
});
it.each([
  { role: "admin", adminRoles: [], status: "active" },
  { role: "member", adminRoles: ["finance"], status: "inactive" },
])("denies profiles without active finance capability", async (profile) => {
  m.profile.mockResolvedValue(profile);
  await expect(requireFinanceProfile("org", "member")).rejects.toMatchObject({ code: "FORBIDDEN" });
});
it("refuses a manual payment with an out-of-tenant recipient before any write", async () => {
  m.select.mockReturnValue(query([{ id: "payer", status: "active" }]));
  await expect(
    applyAdminPaymentOperation("org", "admin", {
      action: "manual_payment",
      payerId: "payer",
      paidForUserId: "foreign",
      amount: 50,
      method: "cash",
    }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(m.insert).not.toHaveBeenCalled();
});
it("uses fee tier year rather than server calendar year", async () => {
  m.tier.mockResolvedValue({ id: "tier", year: 2028 });
  const values = vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) });
  m.insert.mockReturnValue({ values });
  await applyAdminPaymentOperation("org", "admin", {
    action: "assign_fee",
    memberId: "member",
    feeTierId: "tier",
    feeType: "base",
  });
  expect(values).toHaveBeenCalledWith(
    expect.objectContaining({ orgId: "org", userId: "member", year: 2028, assignedBy: "admin" }),
  );
});
it("verifies provider refunds before any local write", async () => {
  m.payment.mockResolvedValue({ id: "pay", paymentStatus: "succeeded", givebutterTransactionId: "txn" });
  m.secrets.mockResolvedValue({ apiKey: "mock" });
  m.verify.mockRejectedValue(new Error("Provider shows no refund"));
  await expect(applyAdminPaymentOperation("org", "admin", { action: "refund", paymentId: "pay" })).rejects.toThrow(
    "Provider shows no refund",
  );
  expect(m.transaction).not.toHaveBeenCalled();
});
it("resets the dues recipient's scholarship, not the payer's, when a payment covered someone else", async () => {
  m.payment.mockResolvedValue({ id: "pay", paymentStatus: "succeeded", givebutterTransactionId: null });
  m.select.mockReturnValue(query([{ id: "pay", paymentStatus: "succeeded", userId: "payer" }]));
  m.profile.mockResolvedValue({ id: "payer", name: "Payer", email: "payer@example.com" });
  const updates: { table: unknown; where: unknown }[] = [];
  m.update.mockImplementation((table: unknown) => ({
    set: () => ({
      where: (where: unknown) => {
        updates.push({ table, where });
        return Object.assign(Promise.resolve(undefined), {
          returning: vi.fn().mockResolvedValue([{ userId: "recipient", year: 2027 }]),
        });
      },
    }),
  }));

  await applyAdminPaymentOperation("org", "admin", { action: "refund", paymentId: "pay" });

  const reset = updates.find((u) => u.table === scholarships);
  expect(reset).toBeDefined();
  const params = new PgDialect().sqlToQuery(reset?.where as never).params;
  expect(params).toEqual(expect.arrayContaining(["org", "recipient", 2027, "used"]));
  expect(params).not.toContain("payer");
});
it("does not relink an already-claimed refund event", async () => {
  m.select
    .mockReturnValueOnce(query([{ id: "pay", paymentStatus: "succeeded", userId: "member" }]))
    .mockReturnValueOnce(query([{ id: "refund", paymentId: "other" }]));
  await expect(
    applyAdminPaymentOperation("org", "admin", { action: "link_refund", paymentId: "pay", refundEventId: "refund" }),
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(m.update).not.toHaveBeenCalled();
});
