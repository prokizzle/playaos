import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  lock: vi.fn(),
  ledger: vi.fn(),
  lifecycle: vi.fn(),
  original: vi.fn(),
  inserted: [] as { table: unknown; values: Record<string, unknown> }[],
  calls: [] as string[],
}));

vi.mock("@playa-os/db/client", () => {
  const tx = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => m.original() }) }) }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        m.inserted.push({ table, values });
        return Object.assign(Promise.resolve(), { returning: async () => [{ id: "void-1" }] });
      },
    }),
  };
  return { dbAdmin: { transaction: async (fn: (t: unknown) => unknown) => fn(tx) } };
});
vi.mock("./refund-locks", () => ({
  lockMemberRefundLedger: async () => {
    m.calls.push("lock");
  },
  lockRefundProfiles: (...args: unknown[]) => {
    m.calls.push("profiles");
    return m.lock(...args);
  },
}));
vi.mock("./member-refund-ledger", () => ({
  readMemberRefundLedger: (...args: unknown[]) => {
    m.calls.push("ledger");
    return m.ledger(...args);
  },
}));
vi.mock("./dues-scope", () => ({ applyProfileLifecycle: m.lifecycle }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logInfo: vi.fn() }));

const { payments, duesPayments } = await import("@playa-os/db/schema");
const { ConflictError, ForbiddenError, ValidationError } = await import("@playa-os/portal-infra/errors/errors");
const { voidManualPayment } = await import("./void-payment");

const LEDGER = { year: 2041, eventId: "event-1" };
const manualRow = {
  userId: "member-1",
  amount: "250.00",
  paymentStatus: "succeeded",
  refundedAt: null,
  givebutterTransactionId: null,
  crowdedIntentId: null,
  crowdedPaymentId: null,
  rawWebhookData: { manual: true },
};
/** The member's ledger: the manual payment, minus `reversed` already refunded or voided. */
function ledgerRows(reversed = 0) {
  const rows: Record<string, unknown>[] = [
    {
      paymentId: "pay-1",
      memberId: "member-1",
      description: "Base dues",
      total: "250.00",
      duesType: "base_dues",
      category: "base_dues",
      paymentDate: "2041-05-01T00:00:00Z",
      paymentMethod: "check",
      paymentStatus: "succeeded",
      rawWebhookData: { manual: true },
      payerName: null,
    },
  ];
  if (reversed > 0)
    rows.push({
      ...rows[0],
      paymentId: "refund-1",
      total: String(-reversed),
      rawWebhookData: { manual: true, refund: true, original_payment_id: "pay-1" },
    });
  return rows;
}
function run(overrides: Partial<Parameters<typeof voidManualPayment>[0]> = {}) {
  return voidManualPayment({
    orgId: "org-1",
    actorProfileId: "admin-1",
    memberId: "member-1",
    paymentId: "pay-1",
    ledger: LEDGER,
    reason: "Check bounced",
    notes: "",
    revertStatus: true,
    ...overrides,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  m.inserted.length = 0;
  m.calls.length = 0;
  m.lock.mockResolvedValue("active");
  m.ledger.mockResolvedValue(ledgerRows());
  m.original.mockResolvedValue([manualRow]);
  m.lifecycle.mockResolvedValue(true);
});

describe("voidManualPayment (playa-0i3qp.11.78)", () => {
  it("locks the ledger before it reads it, then the member and payer profiles", async () => {
    await run();
    expect(m.calls).toEqual(["lock", "ledger", "profiles"]);
    expect(m.lock).toHaveBeenCalledWith(expect.anything(), "org-1", "member-1", ["member-1"]);
  });

  it("locks the payer's profile too when someone else paid", async () => {
    m.original.mockResolvedValue([{ ...manualRow, userId: "payer-1" }]);
    await run();
    expect(m.lock).toHaveBeenCalledWith(expect.anything(), "org-1", "member-1", ["payer-1"]);
  });

  it("appends a negative payment and dues line for the whole balance, tagged as a void", async () => {
    await expect(run({ notes: "NSF" })).resolves.toEqual({ voidPaymentId: "void-1", amount: 250, demoted: true });
    const [payment, line] = m.inserted;
    expect(payment?.table).toBe(payments);
    expect(payment?.values).toMatchObject({
      userId: "member-1",
      amount: "-250.00",
      paymentMethod: "void",
      paymentStatus: "succeeded",
      orgId: "org-1",
      rawWebhookData: {
        manual: true,
        void: true,
        original_payment_id: "pay-1",
        original_payment_amount: "250.00",
        voided_by_profile_id: "admin-1",
        reason: "Check bounced",
        notes: "NSF",
      },
    });
    expect(line?.table).toBe(duesPayments);
    expect(line?.values).toEqual([
      expect.objectContaining({
        paymentId: "void-1",
        itemType: "void",
        total: "-250.00",
        duesType: "base_dues",
        category: "base_dues",
        eventId: "event-1",
        year: null,
        description: "Void: Check bounced: NSF",
        userId: "member-1",
        paidByUserId: null,
      }),
    ]);
  });

  it("books the reversal to the payer who paid on the member's behalf, and its line to the member", async () => {
    m.original.mockResolvedValue([{ ...manualRow, userId: "parent-1" }]);
    await run();
    const [payment, line] = m.inserted;
    expect(payment?.values).toMatchObject({ userId: "parent-1" });
    expect(line?.values).toMatchObject([{ userId: "member-1", paidByUserId: "parent-1" }]);
  });

  it("reverses only what a partial refund left, on the annual ledger when there is no event", async () => {
    m.ledger.mockResolvedValue(ledgerRows(100));
    await expect(run({ ledger: { year: 2041 } })).resolves.toMatchObject({ amount: 150 });
    expect(m.inserted[1]?.values).toMatchObject([{ total: "-150.00", eventId: null, year: 2041 }]);
  });

  it("void of a base+RV payment zeroes both types (playa-0i3qp.11.87)", async () => {
    const [base] = ledgerRows();
    m.ledger.mockResolvedValue([
      { ...base, total: "200.00" },
      { ...base, total: "120.00", duesType: "rv_30amp", category: "rv_dues" },
    ]);
    await expect(run()).resolves.toMatchObject({ amount: 320 });
    expect(m.inserted[0]?.values).toMatchObject({ amount: "-320.00" });
    expect(m.inserted[1]?.values).toMatchObject([
      { duesType: "base_dues", category: "base_dues", total: "-200.00" },
      { duesType: "rv_30amp", category: "rv_dues", total: "-120.00" },
    ]);
  });

  it("voids what each type has left after a typed partial refund", async () => {
    const [base] = ledgerRows();
    const refund = {
      ...base,
      paymentId: "refund-1",
      rawWebhookData: { manual: true, refund: true, original_payment_id: "pay-1" },
    };
    m.ledger.mockResolvedValue([
      { ...base, total: "200.00" },
      { ...base, total: "120.00", duesType: "rv_30amp", category: "rv_dues" },
      { ...refund, total: "-50.00" },
      { ...refund, total: "-30.00", duesType: "rv_30amp", category: "rv_dues" },
    ]);
    await expect(run()).resolves.toMatchObject({ amount: 240 });
    expect(m.inserted[1]?.values).toMatchObject([{ total: "-150.00" }, { total: "-90.00" }]);
  });

  it("demotes by the refund's rule only when the admin confirmed it", async () => {
    await run();
    expect(m.lifecycle).toHaveBeenCalledWith(expect.anything(), "org-1", LEDGER, {
      action: "voidManualPayment",
      memberId: "member-1",
      to: "approved",
    });
    m.lifecycle.mockClear();
    await expect(run({ revertStatus: false })).resolves.toMatchObject({ demoted: false });
    expect(m.lifecycle).not.toHaveBeenCalled();
  });

  it("refuses a member outside the organization", async () => {
    m.lock.mockResolvedValue(undefined);
    await expect(run()).rejects.toBeInstanceOf(ForbiddenError);
    expect(m.inserted).toEqual([]);
  });

  it("refuses a payment with nothing left to reverse", async () => {
    m.ledger.mockResolvedValue(ledgerRows(250));
    await expect(run()).rejects.toBeInstanceOf(ConflictError);
    expect(m.inserted).toEqual([]);
  });

  it.each([
    ["a Givebutter payment", { givebutterTransactionId: "gb-1" }],
    ["a Crowded payment", { crowdedPaymentId: "cr-1" }],
    ["a payment not recorded by hand", { rawWebhookData: { source: "import" } }],
    ["a refunded payment", { refundedAt: "2041-06-01T00:00:00Z" }],
  ])("refuses %s", async (_name, row) => {
    m.original.mockResolvedValue([{ ...manualRow, ...row }]);
    await expect(run()).rejects.toBeInstanceOf(ValidationError);
    expect(m.inserted).toEqual([]);
  });
});
