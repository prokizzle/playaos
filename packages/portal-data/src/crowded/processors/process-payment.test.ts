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
    crowdedIntentId: "payments.crowdedIntentId",
    userId: "payments.userId",
    duesCollectionId: "payments.duesCollectionId",
  },
  addOns: {
    id: "addOns.id",
    orgId: "addOns.orgId",
    eventId: "addOns.eventId",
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
  duesCollections: {
    id: "duesCollections.id",
    orgId: "duesCollections.orgId",
    crowdedCollectionId: "duesCollections.crowdedCollectionId",
  },
  eventParticipations: {
    profileId: "eventParticipations.profileId",
    orgId: "eventParticipations.orgId",
    eventId: "eventParticipations.eventId",
  },
  transactionReconciliationSkipped: {
    orgId: "transactionReconciliationSkipped.orgId",
    markerKey: "transactionReconciliationSkipped.markerKey",
  },
}));

const drizzleMock = vi.hoisted(() => ({
  and: vi.fn((...conditions: Condition[]): Condition => ({ type: "and", conditions })),
  eq: vi.fn((left: unknown, right: unknown): Condition => ({ type: "eq", left, right })),
  ne: vi.fn((left: unknown, right: unknown): Condition => ({ type: "ne", left, right })),
  isNull: vi.fn((left: unknown): Condition => ({ type: "isNull", left })),
  isNotNull: vi.fn((left: unknown): Condition => ({ type: "isNotNull", left })),
  sql: vi.fn(() => ({ type: "sql" })),
}));

vi.mock("@playa-os/db/schema", () => schemaMock);
vi.mock("drizzle-orm", () => drizzleMock);
// The reversal lookup itself is tested in reversal-guard.test.ts; here it is controlled per test.
const findReversal = vi.hoisted(() => vi.fn(async (): Promise<string | null> => null));
vi.mock("../../payments/reversal-guard", () => ({ findPaymentReversal: findReversal }));

import {
  CONTACT_NOT_FOUND_ERROR,
  INTENT_ALREADY_PAID_ERROR,
  INVALID_PAYLOAD_ERROR,
  PAYMENT_ORG_MISMATCH_ERROR,
  processCrowdedPayment,
} from "./process-payment";

interface PaymentRow {
  id: string;
  orgId: string;
}

interface AddOnRow {
  id: string;
  externalRef: string | null;
  eventId?: string | null;
  year?: number | null;
}

interface MockConfig {
  payer?: { id: string };
  /** The payment as the refund re-read sees it under its row lock. */
  lockedPayment?: { paymentStatus: string; refundedAt: string | null };
  existingPayment?: PaymentRow;
  /** The checkout's row for the event's intent (crowded_intent_id). */
  intentRow?: PaymentRow & { userId: string | null; crowdedPaymentId: string | null };
  insertedPayment?: PaymentRow;
  addOnCandidates?: readonly AddOnRow[];
  duesCollection?: boolean;
  participant?: boolean;
}

interface Write {
  table: unknown;
  values: Record<string, unknown>;
  conflict?: { target?: unknown; targetWhere?: unknown };
  where?: unknown;
}

function createDbMock(config: MockConfig) {
  const inserts: Write[] = [];
  const updates: Write[] = [];
  const locks: string[] = [];

  const selectRowsFor = (table: unknown): Record<string, unknown>[] => {
    if (table === schemaMock.profiles) return config.payer ? [config.payer] : [];
    // Spread into a plain object: an interface type has no index signature, so it is not a Record.
    if (table === schemaMock.payments) return config.intentRow ? [{ ...config.intentRow }] : [];
    // Simulates the WHERE ... AND external_ref = data.collectionId filter — only the row(s)
    // matching the event's collectionId would actually come back from a real query.
    if (table === schemaMock.addOns) {
      return (config.addOnCandidates ?? [])
        .filter((a) => a.externalRef === EVENT.data.collectionId)
        .map(({ id, eventId = null, year = null }) => ({ id, eventId, year }));
    }
    if (table === schemaMock.duesCollections) return config.duesCollection ? [{ id: "dues-1" }] : [];
    if (table === schemaMock.eventParticipations) return config.participant ? [{ profileId: "profile-1" }] : [];
    return [];
  };

  const insertReturning = (table: unknown, write: Write) => {
    const rows = table === schemaMock.payments && config.insertedPayment ? [config.insertedPayment] : [];
    const settled = Object.assign(Promise.resolve(rows), { returning: () => Promise.resolve(rows) });
    return {
      onConflictDoNothing: () => settled,
      onConflictDoUpdate: (conflict: { target?: unknown; targetWhere?: unknown }) => {
        write.conflict = conflict;
        return settled;
      },
      returning: () => Promise.resolve(rows),
    };
  };

  const builder = {
    select: vi.fn((fields?: Record<string, unknown>) => ({
      from: (table: unknown) => ({
        where: () => {
          // The refund re-read under the payment's row lock (playa-0i3qp.11.69 review).
          const rows =
            fields && "refundedAt" in fields
              ? [config.lockedPayment ?? { paymentStatus: "succeeded", refundedAt: null }]
              : selectRowsFor(table);
          const limit = (n: number) => {
            const page = rows.slice(0, n);
            const lock = (mode: string) => {
              locks.push(mode);
              return Promise.resolve(page);
            };
            return Object.assign(Promise.resolve(page), { for: lock });
          };
          return Object.assign(Promise.resolve(rows), { limit });
        },
      }),
    })),
    insert: vi.fn((table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        const write: Write = { table, values };
        inserts.push(write);
        return Object.assign(Promise.resolve(undefined), insertReturning(table, write));
      },
    })),
    update: vi.fn((table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: (where: unknown) => {
          updates.push({ table, values, where });
          return Promise.resolve(undefined);
        },
      }),
    })),
    // Normal-path payment lookup (find-or-create by globally-unique Crowded payment id).
    query: { payments: { findFirst: () => Promise.resolve(config.existingPayment ?? null) } },
  };

  const db = Object.assign(builder, {
    transaction: vi.fn(async (cb: (tx: typeof builder) => Promise<unknown>) => cb(builder)),
  });

  return { db: db as never, inserts, updates, locks };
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
  afterEach(() => vi.restoreAllMocks());

  const recorded = { payer: { id: "profile-1" }, insertedPayment: { id: "payment-1", orgId: "org-1" } };
  const marker = (inserts: Write[]) => inserts.find((i) => i.table === schemaMock.transactionReconciliationSkipped);
  const credit = (inserts: Write[]) => inserts.find((i) => i.table === schemaMock.memberAddOns);
  // An attributed delivery closes the payment's marker (playa-0i3qp.11.69).
  const markerResolved = (updates: Write[]) =>
    updates.some(
      (u) => u.table === schemaMock.transactionReconciliationSkipped && u.values.resolution === "auto_resolved",
    );

  it("records the payment and credits an annual add-on in the add-on's own year, not the timestamp's", async () => {
    const { db, inserts, updates } = createDbMock({
      ...recorded,
      addOnCandidates: [{ id: "addon-1", externalRef: "cw-collection-1", year: 2027 }],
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
    expect(credit(inserts)?.values).toMatchObject({
      memberId: "profile-1",
      addOnId: "addon-1",
      eventId: null,
      status: "purchased",
      externalTransactionRef: "cw-payment-1",
      source: "webhook",
      year: 2027,
    });
    expect(credit(inserts)?.conflict?.targetWhere).toEqual({ type: "isNull", left: schemaMock.memberAddOns.eventId });
    // The add-on match carries no year filter: the timestamp never picks the year.
    expect(drizzleMock.eq).not.toHaveBeenCalledWith(schemaMock.addOns.year, expect.anything());
    expect(markerResolved(updates)).toBe(true);
  });

  it("credits an event add-on to its event for a participant, on the event key", async () => {
    const { db, inserts } = createDbMock({
      ...recorded,
      participant: true,
      addOnCandidates: [{ id: "addon-1", externalRef: "cw-collection-1", eventId: "event-a" }],
    });

    await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
    });
    expect(credit(inserts)?.values).toMatchObject({ eventId: "event-a", year: null });
    expect(credit(inserts)?.conflict).toMatchObject({
      target: [
        schemaMock.memberAddOns.orgId,
        schemaMock.memberAddOns.eventId,
        schemaMock.memberAddOns.memberId,
        schemaMock.memberAddOns.addOnId,
      ],
      targetWhere: { type: "isNotNull", left: schemaMock.memberAddOns.eventId },
    });
  });

  it.each([
    [
      "not_event_participant",
      { participant: false, addOnCandidates: [{ id: "a", externalRef: "cw-collection-1", eventId: "event-a" }] },
    ],
    [
      "ambiguous_collection",
      {
        addOnCandidates: [
          { id: "a", externalRef: "cw-collection-1", year: 2026 },
          { id: "b", externalRef: "cw-collection-1", year: 2027 },
        ],
      },
    ],
    ["unmapped_collection", { addOnCandidates: [{ id: "a", externalRef: "some-other-collection", year: 2026 }] }],
    [
      "ledgerless_add_on",
      { addOnCandidates: [{ id: "a", externalRef: "cw-collection-1", eventId: null, year: null }] },
    ],
  ] as const)("records the payment, credits nothing and flags %s", async (reason, config) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { db, inserts, updates } = createDbMock({ ...recorded, ...config });

    await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
      unattributed: reason,
    });
    expect(inserts.some((i) => i.table === schemaMock.payments)).toBe(true);
    expect(credit(inserts)).toBeUndefined();
    expect(marker(inserts)?.values).toEqual({
      orgId: "org-1",
      markerKey: "crowded-attribution:payment-1",
      reason,
    });
    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toEqual({
      event: "crowded_unattributed",
      orgId: "org-1",
      paymentId: "payment-1",
      collectionId: "cw-collection-1",
      reason,
    });
    expect(markerResolved(updates)).toBe(false);
  });

  it("leaves a dues collection's payment to the dues side, unflagged", async () => {
    const { db, inserts, updates } = createDbMock({ ...recorded, duesCollection: true });

    await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
    });
    expect(credit(inserts)).toBeUndefined();
    expect(marker(inserts)).toBeUndefined();
    expect(markerResolved(updates)).toBe(true);
  });

  it.each([
    ["refunded", { paymentStatus: "refunded", refundedAt: "2041-08-14T00:00:00.000Z" }],
    ["given a refund time", { paymentStatus: "succeeded", refundedAt: "2041-08-14T00:00:00.000Z" }],
  ])("credits, links and closes nothing for a payment %s under its row lock", async (_label, lockedPayment) => {
    const { db, inserts, updates, locks } = createDbMock({
      ...recorded,
      lockedPayment,
      duesCollection: true,
      addOnCandidates: [{ id: "addon-1", externalRef: "cw-collection-1", year: 2026 }],
    });

    await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
      skipped: "refunded",
    });
    // The intent probe, then the refund re-read of the recorded payment.
    expect(locks).toEqual(["update", "update"]);
    expect(credit(inserts)).toBeUndefined();
    expect(marker(inserts)).toBeUndefined();
    expect(updates).toEqual([]);
  });

  it("credits, links and closes nothing for a payment a void or manual refund reversed", async () => {
    findReversal.mockResolvedValueOnce("already_reversed");
    const { db, inserts, updates, locks } = createDbMock({
      ...recorded,
      duesCollection: true,
      addOnCandidates: [{ id: "addon-1", externalRef: "cw-collection-1", year: 2026 }],
    });

    await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
      skipped: "reversed",
    });
    // The check runs under the payment's row lock, on the locked row.
    expect(locks).toEqual(["update", "update"]);
    expect(findReversal).toHaveBeenCalledWith(expect.anything(), "org-1", expect.anything());
    expect(credit(inserts)).toBeUndefined();
    expect(marker(inserts)).toBeUndefined();
    expect(updates).toEqual([]);
  });

  it("links an unlinked payment to the dues collection before closing its marker", async () => {
    const { db, updates } = createDbMock({ ...recorded, duesCollection: true });

    await processCrowdedPayment({ db }, EVENT, "org-1");

    const link = updates.findIndex((w) => w.table === schemaMock.payments);
    expect(updates[link]).toEqual({
      table: schemaMock.payments,
      values: { duesCollectionId: "dues-1" },
      where: {
        type: "and",
        conditions: [
          { type: "eq", left: schemaMock.payments.id, right: "payment-1" },
          { type: "eq", left: schemaMock.payments.orgId, right: "org-1" },
          { type: "isNull", left: schemaMock.payments.duesCollectionId },
        ],
      },
    });
    const close = updates.findIndex((w) => w.table === schemaMock.transactionReconciliationSkipped);
    expect(link).toBeLessThan(close);
  });

  it("rejects a malformed timestamp as non-retryable (no DB writes)", async () => {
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

  it("is idempotent on a redelivered event — reuses the payment and upserts the same credit", async () => {
    const { db, inserts } = createDbMock({
      payer: { id: "profile-1" },
      existingPayment: { id: "payment-1", orgId: "org-1" },
      addOnCandidates: [{ id: "addon-1", externalRef: "cw-collection-1", year: 2026 }],
    });

    await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
    });
    // No new payment row inserted — the existing one (found by crowded_payment_id) was reused.
    expect(inserts.some((i) => i.table === schemaMock.payments)).toBe(false);
    // The credit is an upsert on its annual key, so a redelivery converges instead of duplicating.
    expect(credit(inserts)?.conflict?.target).toEqual([
      schemaMock.memberAddOns.orgId,
      schemaMock.memberAddOns.memberId,
      schemaMock.memberAddOns.addOnId,
      schemaMock.memberAddOns.year,
    ]);
  });

  describe("the checkout's pending intent row (playa-0i3qp.11.68)", () => {
    const pending = { id: "pending-1", orgId: "org-1", userId: "profile-1", crowdedPaymentId: null };
    const payments = (writes: Write[]) => writes.filter((w) => w.table === schemaMock.payments);

    it("completes the pending row in place instead of inserting a second payment", async () => {
      const { db, inserts, updates, locks } = createDbMock({
        payer: { id: "profile-1" },
        intentRow: pending,
        duesCollection: true,
      });

      await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
        success: true,
        userId: "profile-1",
      });

      expect(payments(inserts)).toHaveLength(0);
      // The intent row, then the refund re-read of the same row.
      expect(locks).toEqual(["update", "update"]);
      expect(drizzleMock.eq).toHaveBeenCalledWith(schemaMock.payments.crowdedIntentId, "cw-intent-1");
      // The settle, then the dues link (a no-op for an intent row born linked).
      expect(payments(updates)).toHaveLength(2);
      expect(payments(updates)[1]?.values).toEqual({ duesCollectionId: "dues-1" });
      expect(payments(updates)[0]?.values).toEqual({
        crowdedPaymentId: "cw-payment-1",
        amount: "50",
        paymentMethod: "card",
        paymentStatus: "succeeded",
        paymentDate: EVENT.timestamp,
        rawWebhookData: EVENT.data,
      });
    });

    it("keeps the intent's member when the paying contact resolves to someone else, and warns", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const { db, updates } = createDbMock({
        payer: { id: "profile-2" },
        intentRow: pending,
      });

      await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toMatchObject({ success: true });

      expect(updates[0]?.values).not.toHaveProperty("userId");
      expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toEqual({
        event: "crowded_intent_payer_mismatch",
        orgId: "org-1",
        paymentId: "pending-1",
        intentUserId: "profile-1",
        payerId: "profile-2",
      });
    });

    it("reuses a row a concurrent delivery of the same payment completed while it waited", async () => {
      const { db, inserts, updates } = createDbMock({
        payer: { id: "profile-1" },
        intentRow: { ...pending, crowdedPaymentId: "cw-payment-1" },
      });

      await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toMatchObject({ success: true });
      expect(payments(inserts)).toHaveLength(0);
      expect(payments(updates)).toHaveLength(0);
    });

    it("acks, without crediting, a second payment on an intent another payment completed", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const { db, inserts, updates } = createDbMock({
        payer: { id: "profile-1" },
        intentRow: { ...pending, crowdedPaymentId: "cw-payment-0" },
        addOnCandidates: [{ id: "addon-1", externalRef: "cw-collection-1", year: 2026 }],
      });

      await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
        success: false,
        error: INTENT_ALREADY_PAID_ERROR,
      });
      expect(payments(updates)).toHaveLength(0);
      expect(credit(inserts)).toBeUndefined();
      expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toMatchObject({ event: "crowded_intent_already_paid" });
    });

    it("rejects an intent row owned by another org without touching it", async () => {
      const { db, updates } = createDbMock({
        payer: { id: "profile-1" },
        intentRow: { ...pending, orgId: "other-org" },
      });

      await expect(processCrowdedPayment({ db }, EVENT, "org-1")).resolves.toEqual({
        success: false,
        error: PAYMENT_ORG_MISMATCH_ERROR,
      });
      expect(updates).toHaveLength(0);
    });
  });
});
