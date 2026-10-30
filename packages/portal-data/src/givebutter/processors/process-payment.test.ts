import { afterEach, describe, expect, it, vi } from "vitest";

interface Condition {
  type: string;
  [key: string]: unknown;
}

const schemaMock = vi.hoisted(() => ({
  profiles: { id: "profiles.id", email: "profiles.email", orgId: "profiles.orgId" },
  payments: {
    id: "payments.id",
    orgId: "payments.orgId",
    givebutterTransactionId: "payments.gbTxnId",
    paymentStatus: "payments.paymentStatus",
  },
  duesPayments: {
    id: "duesPayments.id",
    paymentId: "duesPayments.paymentId",
    description: "duesPayments.description",
    userId: "duesPayments.userId",
    orgId: "duesPayments.orgId",
  },
  addOns: {
    id: "addOns.id",
    orgId: "addOns.orgId",
    year: "addOns.year",
    purchaseMethod: "addOns.purchaseMethod",
    isActive: "addOns.isActive",
    externalRef: "addOns.externalRef",
  },
  memberAddOns: {
    memberId: "memberAddOns.memberId",
    addOnId: "memberAddOns.addOnId",
    year: "memberAddOns.year",
    eventId: "memberAddOns.eventId",
    orgId: "memberAddOns.orgId",
    status: "memberAddOns.status",
    externalTransactionRef: "memberAddOns.externalTransactionRef",
  },
  feeTiers: { id: "feeTiers.id", name: "feeTiers.name", year: "feeTiers.year", orgId: "feeTiers.orgId" },
}));

const drizzleMock = vi.hoisted(() => ({
  and: vi.fn((...conditions: Condition[]): Condition => ({ type: "and", conditions })),
  eq: vi.fn((left: unknown, right: unknown): Condition => ({ type: "eq", left, right })),
  ne: vi.fn((left: unknown, right: unknown): Condition => ({ type: "ne", left, right })),
  isNull: vi.fn((left: unknown): Condition => ({ type: "isNull", left })),
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({
    type: "sql",
    text: strings.join("?"),
    values,
  })),
}));

/** True for the Gmail dot-variant fallback query (email-match.ts), false for the exact one. */
const isVariantQuery = (condition: unknown): boolean => JSON.stringify(condition).includes("split_part");

vi.mock("@playa-os/db/schema", () => schemaMock);
const linkInboxRefunds = vi.hoisted(() => vi.fn());
vi.mock("../../payments/refund-inbox", () => ({ linkInboxRefundsToPayment: linkInboxRefunds }));
vi.mock("drizzle-orm", () => drizzleMock);
vi.mock("../../contracts/dues", () => ({ PAYMENT_STATUSES: ["pending", "succeeded", "failed", "refunded"] }));

import {
  INVALID_PAYLOAD_ERROR,
  INVALID_PAYMENT_STATUS_ERROR,
  PAYMENT_ORG_MISMATCH_ERROR,
  processGivebutterPayment,
} from "./process-payment";

interface PaymentRow {
  id: string;
  orgId: string;
  paymentStatus?: string;
}

interface MockConfig {
  /** Returned by the exact-email payer lookup. */
  payer?: { id: string };
  /** Returned by the Gmail dot-variant fallback lookup. */
  payerVariants?: { id: string }[];
  /** Returned by both the refund-path `select` and the normal-path `query.payments.findFirst`. */
  existingPayment?: PaymentRow;
  /** Returned by the normal-path insert when no payment exists yet. */
  insertedPayment?: PaymentRow;
  /** Returned by the FOR UPDATE re-read; defaults to the found or inserted payment. */
  lockedPayment?: PaymentRow;
  existingDues?: { id: string }[];
  addOnCandidates?: { id: string; externalRef: string | null }[];
}

function createDbMock(config: MockConfig) {
  const inserts: { table: unknown; values: Record<string, unknown> }[] = [];
  const updates: { table: unknown; values: Record<string, unknown> }[] = [];

  const selectRowsFor = (table: unknown, condition: unknown): Record<string, unknown>[] => {
    if (table === schemaMock.profiles) {
      if (isVariantQuery(condition)) return config.payerVariants ?? [];
      return config.payer ? [config.payer] : [];
    }
    if (table === schemaMock.payments) {
      // The FOR UPDATE re-read (lockPaymentRow) sees the row as committed at lock time.
      const row = config.lockedPayment ?? config.existingPayment ?? config.insertedPayment;
      return row ? [row] : [];
    }
    if (table === schemaMock.duesPayments) return config.existingDues ?? [];
    if (table === schemaMock.addOns) return config.addOnCandidates ?? [];
    if (table === schemaMock.feeTiers) return [];
    return [];
  };

  const rowLocks: string[] = [];

  // Awaitable rows that also support `.limit()` (resolveTierDues chains `.limit(1)`) and
  // `.for()` (lockPaymentRow chains `.for("update")`).
  const awaitableRows = (rows: Record<string, unknown>[]) =>
    Object.assign(Promise.resolve(rows), {
      limit: () => Promise.resolve(rows),
      for: (mode: string) => {
        rowLocks.push(mode);
        return Promise.resolve(rows);
      },
    });

  const insertReturning = (table: unknown) => {
    const rows = table === schemaMock.payments && config.insertedPayment ? [config.insertedPayment] : [];
    const settled = Object.assign(Promise.resolve(rows), { returning: () => Promise.resolve(rows) });
    return {
      onConflictDoNothing: () => settled,
      onConflictDoUpdate: () => settled,
      returning: () => Promise.resolve(rows),
    };
  };

  const builder = {
    select: vi.fn(() => ({
      from: (table: unknown) => ({ where: (condition: unknown) => awaitableRows(selectRowsFor(table, condition)) }),
    })),
    // pg_advisory_xact_lock (transaction-lock.ts); rows come back as a plain array.
    execute: vi.fn(() => Promise.resolve([])),
    insert: vi.fn((table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        inserts.push({ table, values });
        return Object.assign(Promise.resolve(undefined), insertReturning(table));
      },
    })),
    update: vi.fn((table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          updates.push({ table, values });
          return Promise.resolve(undefined);
        },
      }),
    })),
    // Normal-path payment lookup (find-or-create by globally-unique transaction id).
    query: { payments: { findFirst: () => Promise.resolve(config.existingPayment ?? null) } },
  };

  const db = Object.assign(builder, {
    transaction: vi.fn(async (cb: (tx: typeof builder) => Promise<unknown>) => cb(builder)),
  });

  return { db: db as never, tx: builder, inserts, updates, rowLocks };
}

const PAYMENT = {
  event: "transaction.succeeded",
  data: {
    id: "gb-txn-1",
    amount: 250,
    email: "payer@example.com",
    first_name: "Pat",
    last_name: "Payer",
    payment_method: "card",
    status: "succeeded",
    created_at: "2026-08-29T12:00:00.000Z",
    // Nested transaction id intentionally differs from data.id — add-ons + the payment must
    // key off the top-level data.id so refunds (enqueued with data.id) match (PLA-824).
    transactions: [
      {
        id: "gb-inner-txn-1",
        amount: 250,
        captured_at: "2026-08-29T12:00:05.000Z",
        line_items: [{ type: "item", description: "Swag Pack 2026", price: 50, discount: 0, total: 50, quantity: 1 }],
      },
    ],
  },
};

describe("processGivebutterPayment", () => {
  afterEach(() => vi.clearAllMocks());

  it("records the dues line item (with paidByUserId) and credits a matching add-on purchase", async () => {
    const { db, inserts } = createDbMock({
      payer: { id: "profile-1" },
      insertedPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" },
      existingDues: [],
      addOnCandidates: [{ id: "addon-1", externalRef: "Swag Pack 2026" }],
    });

    await expect(processGivebutterPayment({ db }, PAYMENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
    });

    expect(inserts.some((i) => i.table === schemaMock.payments)).toBe(true);
    const duesInsert = inserts.find((i) => i.table === schemaMock.duesPayments);
    // paidByUserId set at insert so a later ticket.created userId rewrite preserves the payer.
    expect(duesInsert?.values).toMatchObject({ userId: "profile-1", paidByUserId: "profile-1" });
    const addOnInsert = inserts.find((i) => i.table === schemaMock.memberAddOns);
    expect(addOnInsert?.values).toMatchObject({
      memberId: "profile-1",
      addOnId: "addon-1",
      status: "purchased",
      externalTransactionRef: "gb-txn-1",
      source: "webhook",
      year: 2026,
    });
  });

  it("does not credit an add-on when no line item matches an external_ref", async () => {
    const { db, inserts } = createDbMock({
      payer: { id: "profile-1" },
      insertedPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" },
      addOnCandidates: [{ id: "addon-1", externalRef: "Different Add-On" }],
    });

    await processGivebutterPayment({ db }, PAYMENT, "org-1");
    expect(inserts.some((i) => i.table === schemaMock.memberAddOns)).toBe(false);
  });

  it("records a public-payer payment with userId null and skips member side effects", async () => {
    const { db, inserts } = createDbMock({
      payer: undefined,
      insertedPayment: { id: "payment-anon", orgId: "org-1", paymentStatus: "succeeded" },
    });
    await expect(processGivebutterPayment({ db }, PAYMENT, "org-1")).resolves.toEqual({
      success: true,
      userId: null,
    });
    const paymentInsert = inserts.find((i) => i.table === schemaMock.payments);
    expect(paymentInsert?.values).toEqual(expect.objectContaining({ userId: null, orgId: "org-1" }));
    expect(inserts.some((i) => i.table === schemaMock.duesPayments)).toBe(false);
    expect(inserts.some((i) => i.table === schemaMock.memberAddOns)).toBe(false);
  });

  it("does not overwrite an existing userId on a public-payer replay", async () => {
    const { db, updates } = createDbMock({
      payer: undefined,
      existingPayment: { id: "payment-linked", orgId: "org-1", paymentStatus: "succeeded" },
    });
    await expect(processGivebutterPayment({ db }, PAYMENT, "org-1")).resolves.toEqual({
      success: true,
      userId: null,
    });
    const paymentUpdate = updates.find((u) => u.table === schemaMock.payments);
    expect(paymentUpdate?.values).toBeDefined();
    expect(paymentUpdate?.values).not.toHaveProperty("userId");
  });

  it("rejects an unrecognized payment status as non-retryable (no DB writes)", async () => {
    const { db, inserts } = createDbMock({ payer: { id: "profile-1" } });
    const badStatus = { ...PAYMENT, data: { ...PAYMENT.data, status: "weird_status" } };
    await expect(processGivebutterPayment({ db }, badStatus, "org-1")).resolves.toEqual({
      success: false,
      error: INVALID_PAYMENT_STATUS_ERROR,
    });
    expect(inserts).toHaveLength(0);
  });

  it("rejects a malformed created_at as non-retryable (NaN year guard, no DB writes)", async () => {
    const { db, inserts } = createDbMock({ payer: { id: "profile-1" } });
    const badDate = { ...PAYMENT, data: { ...PAYMENT.data, created_at: "not-a-date" } };
    await expect(processGivebutterPayment({ db }, badDate, "org-1")).resolves.toEqual({
      success: false,
      error: INVALID_PAYLOAD_ERROR,
    });
    expect(inserts).toHaveLength(0);
  });

  it("rejects a transaction id owned by another org (cross-tenant guard)", async () => {
    const { db, updates } = createDbMock({
      payer: { id: "profile-1" },
      existingPayment: { id: "payment-x", orgId: "other-org", paymentStatus: "succeeded" },
    });
    await expect(processGivebutterPayment({ db }, PAYMENT, "org-1")).resolves.toEqual({
      success: false,
      error: PAYMENT_ORG_MISMATCH_ERROR,
    });
    // Never touches the other org's payment row.
    expect(updates.some((u) => u.table === schemaMock.payments)).toBe(false);
    expect(linkInboxRefunds).not.toHaveBeenCalled();
  });

  it("links early-arriving inbox refunds to the payment it records", async () => {
    const { db } = createDbMock({
      payer: { id: "profile-1" },
      insertedPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" },
      existingDues: [],
      addOnCandidates: [],
    });
    await processGivebutterPayment({ db }, PAYMENT, "org-1");
    expect(linkInboxRefunds).toHaveBeenCalledWith(expect.anything(), "org-1", String(PAYMENT.data.id), "payment-1");
  });

  // PLA-1186: concurrent deliveries of one transaction must not both insert dues lines.
  it("takes the per-transaction advisory lock before reading anything", async () => {
    const { db, tx } = createDbMock({
      payer: { id: "profile-1" },
      insertedPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" },
    });
    await processGivebutterPayment({ db }, PAYMENT, "org-1");

    expect(tx.execute).toHaveBeenCalledTimes(1);
    expect(tx.execute.mock.invocationCallOrder[0]).toBeLessThan(tx.select.mock.invocationCallOrder[0] ?? 0);
    expect(tx.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining("pg_advisory_xact_lock"),
        values: ["givebutter-transaction:gb-txn-1"],
      }),
    );
  });

  it("replays an already-recorded transaction as updates, not duplicate dues lines", async () => {
    const { db, inserts, updates } = createDbMock({
      payer: { id: "profile-1" },
      existingPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" },
      existingDues: [{ id: "dues-1" }],
    });
    await expect(processGivebutterPayment({ db }, PAYMENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
    });
    expect(inserts.some((i) => i.table === schemaMock.payments)).toBe(false);
    expect(inserts.some((i) => i.table === schemaMock.duesPayments)).toBe(false);
    expect(updates.find((u) => u.table === schemaMock.duesPayments)?.values).toMatchObject({
      paidByUserId: "profile-1",
    });
  });

  // WAFW-462: a dotted Gmail address must credit the member, not fall through to a public payer.
  it("credits a Gmail dot-variant payer to the existing member", async () => {
    const { db, inserts } = createDbMock({
      payer: undefined,
      payerVariants: [{ id: "profile-real" }],
      insertedPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" },
    });
    const dotted = { ...PAYMENT, data: { ...PAYMENT.data, email: "pat.payer@gmail.com" } };
    await expect(processGivebutterPayment({ db }, dotted, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-real",
    });
    expect(inserts.find((i) => i.table === schemaMock.duesPayments)?.values).toMatchObject({ userId: "profile-real" });
  });

  it("does not apply the dot-insensitive fallback to non-Gmail addresses", async () => {
    const { db } = createDbMock({
      payer: undefined,
      payerVariants: [{ id: "profile-other" }],
      insertedPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" },
    });
    const dotted = { ...PAYMENT, data: { ...PAYMENT.data, email: "pat.payer@example.com" } };
    await expect(processGivebutterPayment({ db }, dotted, "org-1")).resolves.toEqual({ success: true, userId: null });
  });

  it("records a payer matching several profiles unattributed, never guessing", async () => {
    const { db, inserts } = createDbMock({
      payer: undefined,
      payerVariants: [{ id: "profile-a" }, { id: "profile-b" }],
      insertedPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" },
    });
    const dotted = { ...PAYMENT, data: { ...PAYMENT.data, email: "pat.payer@gmail.com" } };
    await expect(processGivebutterPayment({ db }, dotted, "org-1")).resolves.toEqual({
      success: true,
      userId: null,
      ambiguousPayer: true,
    });
    expect(inserts.find((i) => i.table === schemaMock.payments)?.values).toMatchObject({ userId: null });
    expect(inserts.some((i) => i.table === schemaMock.duesPayments)).toBe(false);
    expect(inserts.some((i) => i.table === schemaMock.memberAddOns)).toBe(false);
  });

  // #1954 review: the refund RPC locks the payment row, so the status must be read under that
  // lock. A refund committing after findPayment must not be overwritten back to succeeded.
  it("re-reads the payment under a row lock and skips when a refund committed in between", async () => {
    const { db, inserts, updates, rowLocks } = createDbMock({
      payer: { id: "profile-1" },
      existingPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" },
      lockedPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "refunded" },
      addOnCandidates: [{ id: "addon-1", externalRef: "Swag Pack 2026" }],
    });
    await expect(processGivebutterPayment({ db }, PAYMENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
      skipped: true,
    });
    expect(rowLocks).toEqual(["update"]);
    expect(updates.some((u) => u.table === schemaMock.payments)).toBe(false);
    expect(inserts.some((i) => i.table === schemaMock.duesPayments)).toBe(false);
    expect(inserts.some((i) => i.table === schemaMock.memberAddOns)).toBe(false);
  });

  it("skips a success replay for an already-refunded payment (no resurrection)", async () => {
    const { db, inserts, updates } = createDbMock({
      payer: { id: "profile-1" },
      existingPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "refunded" },
      addOnCandidates: [{ id: "addon-1", externalRef: "Swag Pack 2026" }],
    });
    await expect(processGivebutterPayment({ db }, PAYMENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
      skipped: true,
    });
    // No payment refresh, no dues, no add-on resurrection.
    expect(updates.some((u) => u.table === schemaMock.payments)).toBe(false);
    expect(inserts.some((i) => i.table === schemaMock.memberAddOns)).toBe(false);
    expect(inserts.some((i) => i.table === schemaMock.duesPayments)).toBe(false);
  });
});
