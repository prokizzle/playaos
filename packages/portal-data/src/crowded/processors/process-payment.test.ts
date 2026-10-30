import { afterEach, describe, expect, it, vi } from "vitest";

interface Condition {
  type: string;
  [key: string]: unknown;
}

const schemaMock = vi.hoisted(() => ({
  profiles: { id: "profiles.id", crowdedContactId: "profiles.crowdedContactId", orgId: "profiles.orgId" },
  payments: {
    id: "payments.id",
    orgId: "payments.orgId",
    crowdedPaymentId: "payments.crowdedPaymentId",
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
}));

const drizzleMock = vi.hoisted(() => ({
  and: vi.fn((...conditions: Condition[]): Condition => ({ type: "and", conditions })),
  eq: vi.fn((left: unknown, right: unknown): Condition => ({ type: "eq", left, right })),
  ne: vi.fn((left: unknown, right: unknown): Condition => ({ type: "ne", left, right })),
  isNull: vi.fn((left: unknown): Condition => ({ type: "isNull", left })),
}));

vi.mock("@playa-os/db/schema", () => schemaMock);
vi.mock("drizzle-orm", () => drizzleMock);

import {
  CONTACT_NOT_FOUND_ERROR,
  INVALID_PAYLOAD_ERROR,
  PAYMENT_ORG_MISMATCH_ERROR,
  processCrowdedPayment,
} from "./process-payment";

interface PaymentRow {
  id: string;
  orgId: string;
}

interface MockConfig {
  payer?: { id: string };
  existingPayment?: PaymentRow;
  insertedPayment?: PaymentRow;
  addOnCandidates?: { id: string; externalRef: string | null }[];
}

function createDbMock(config: MockConfig) {
  const inserts: { table: unknown; values: Record<string, unknown> }[] = [];

  const selectRowsFor = (table: unknown): Record<string, unknown>[] => {
    if (table === schemaMock.profiles) return config.payer ? [config.payer] : [];
    // Simulates the WHERE ... AND external_ref = data.collectionId filter — only the row(s)
    // matching the event's collectionId would actually come back from a real query.
    if (table === schemaMock.addOns) {
      return (config.addOnCandidates ?? [])
        .filter((a) => a.externalRef === EVENT.data.collectionId)
        .map(({ id }) => ({ id }));
    }
    return [];
  };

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
      from: (table: unknown) => ({ where: () => Promise.resolve(selectRowsFor(table)) }),
    })),
    insert: vi.fn((table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        inserts.push({ table, values });
        return Object.assign(Promise.resolve(undefined), insertReturning(table));
      },
    })),
    // Normal-path payment lookup (find-or-create by globally-unique Crowded payment id).
    query: { payments: { findFirst: () => Promise.resolve(config.existingPayment ?? null) } },
  };

  const db = Object.assign(builder, {
    transaction: vi.fn(async (cb: (tx: typeof builder) => Promise<unknown>) => cb(builder)),
  });

  return { db: db as never, inserts };
}

const EVENT = {
  eventId: "evt-1",
  eventType: "collect.payment.succeeded",
  version: "1.0",
  timestamp: "2026-08-13T12:00:00.000Z",
  context: { partnerId: "partner-1", organizationId: "crowded-org-1", chapterId: "chapter-1" },
  data: {
    paymentId: "cw-payment-1",
    intentId: "cw-intent-1",
    collectionId: "cw-collection-1",
    contactId: "cw-contact-1",
    amount: 5000,
    fee: 0,
    method: "card" as const,
    status: "succeeded" as const,
  },
};

describe("processCrowdedPayment", () => {
  afterEach(() => vi.clearAllMocks());

  it("records the payment and credits a matching add-on purchase", async () => {
    const { db, inserts } = createDbMock({
      payer: { id: "profile-1" },
      insertedPayment: { id: "payment-1", orgId: "org-1" },
      addOnCandidates: [{ id: "addon-1", externalRef: "cw-collection-1" }],
    });

    await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
    });

    const paymentInsert = inserts.find((i) => i.table === schemaMock.payments);
    expect(paymentInsert?.values).toMatchObject({
      orgId: "org-1",
      userId: "profile-1",
      crowdedIntentId: "cw-intent-1",
      crowdedPaymentId: "cw-payment-1",
      amount: "50",
      paymentStatus: "succeeded",
    });
    const addOnInsert = inserts.find((i) => i.table === schemaMock.memberAddOns);
    expect(addOnInsert?.values).toMatchObject({
      memberId: "profile-1",
      addOnId: "addon-1",
      status: "purchased",
      externalTransactionRef: "cw-payment-1",
      source: "webhook",
      year: 2026,
    });
  });

  it("does not credit an add-on when no collection matches an external_ref", async () => {
    const { db, inserts } = createDbMock({
      payer: { id: "profile-1" },
      insertedPayment: { id: "payment-1", orgId: "org-1" },
      addOnCandidates: [{ id: "addon-1", externalRef: "some-other-collection" }],
    });

    await processCrowdedPayment({ db }, EVENT, "org-1");
    expect(inserts.some((i) => i.table === schemaMock.memberAddOns)).toBe(false);
  });

  it("rejects a malformed timestamp as non-retryable (NaN year guard, no DB writes)", async () => {
    const { db, inserts } = createDbMock({ payer: { id: "profile-1" } });
    const badTimestamp = { ...EVENT, timestamp: "not-a-date" };
    await expect(processCrowdedPayment({ db }, badTimestamp, "org-1")).resolves.toEqual({
      success: false,
      error: INVALID_PAYLOAD_ERROR,
    });
    expect(inserts).toHaveLength(0);
  });

  it("reports a missing contact-linked profile without throwing (non-retryable)", async () => {
    const { db, inserts } = createDbMock({ payer: undefined });
    await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
      success: false,
      error: CONTACT_NOT_FOUND_ERROR,
    });
    expect(inserts.some((i) => i.table === schemaMock.payments)).toBe(false);
  });

  it("rejects a payment id owned by another org (cross-tenant guard)", async () => {
    const { db, inserts } = createDbMock({
      payer: { id: "profile-1" },
      existingPayment: { id: "payment-x", orgId: "other-org" },
    });
    await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
      success: false,
      error: PAYMENT_ORG_MISMATCH_ERROR,
    });
    expect(inserts.some((i) => i.table === schemaMock.memberAddOns)).toBe(false);
  });

  it("is idempotent on a redelivered event — reuses the existing payment row", async () => {
    const { db, inserts } = createDbMock({
      payer: { id: "profile-1" },
      existingPayment: { id: "payment-1", orgId: "org-1" },
      addOnCandidates: [{ id: "addon-1", externalRef: "cw-collection-1" }],
    });

    await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
    });
    // No new payment row inserted — the existing one (found by crowded_payment_id) was reused.
    expect(inserts.some((i) => i.table === schemaMock.payments)).toBe(false);
    // Re-crediting the same add-on for the same (member, addOn, year) is the upsert's job —
    // still exercised so a redelivery doesn't silently drop the credit.
    expect(inserts.some((i) => i.table === schemaMock.memberAddOns)).toBe(true);
  });
});
