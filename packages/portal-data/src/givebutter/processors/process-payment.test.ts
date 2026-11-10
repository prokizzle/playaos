import { afterEach, describe, expect, it, vi } from "vitest";

interface Condition {
  type: string;
  [key: string]: unknown;
}

const schemaMock = vi.hoisted(() => ({
  givebutterTierMappings: {
    orgId: "givebutterTierMappings.orgId",
    campaignId: "givebutterTierMappings.campaignId",
    feeTierId: "givebutterTierMappings.feeTierId",
  },
  profiles: { id: "profiles.id", email: "profiles.email", orgId: "profiles.orgId", status: "profiles.status" },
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
    givebutterTicketId: "duesPayments.givebutterTicketId",
    eventId: "duesPayments.eventId",
    year: "duesPayments.year",
  },
  memberDuesStatus: {
    userId: "memberDuesStatus.userId",
    orgId: "memberDuesStatus.orgId",
    year: "memberDuesStatus.year",
    hasPaidBaseDues: "memberDuesStatus.hasPaidBaseDues",
  },
  eventMemberDuesStatus: {
    orgId: "eventMemberDuesStatus.orgId",
    eventId: "eventMemberDuesStatus.eventId",
    userId: "eventMemberDuesStatus.userId",
    hasPaidBaseDues: "eventMemberDuesStatus.hasPaidBaseDues",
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
  feeTiers: { id: "feeTiers.id", name: "feeTiers.name", year: "feeTiers.year", orgId: "feeTiers.orgId" },
  eventParticipations: {
    orgId: "eventParticipations.orgId",
    eventId: "eventParticipations.eventId",
    profileId: "eventParticipations.profileId",
  },
}));

const drizzleMock = vi.hoisted(() => ({
  and: vi.fn((...conditions: Condition[]): Condition => ({ type: "and", conditions })),
  eq: vi.fn((left: unknown, right: unknown): Condition => ({ type: "eq", left, right })),
  ne: vi.fn((left: unknown, right: unknown): Condition => ({ type: "ne", left, right })),
  isNull: vi.fn((left: unknown): Condition => ({ type: "isNull", left })),
  isNotNull: vi.fn((left: unknown): Condition => ({ type: "isNotNull", left })),
  or: vi.fn((...conditions: Condition[]): Condition => ({ type: "or", conditions })),
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({
    type: "sql",
    text: strings.join("?"),
    values,
  })),
}));

/** True for the Gmail dot-variant fallback query (email-match.ts), false for the exact one. */
const isVariantQuery = (condition: unknown): boolean => JSON.stringify(condition).includes("split_part");

vi.mock("@playa-os/db/schema", () => schemaMock);
// Stand-in for the lifecycle gate (its own rules live in payments/dues-scope.test.ts): it promotes
// through the processor's transaction when the scope's dues view row reports base dues paid, so these
// tests keep checking which attendee each delivery order reaches (playa-0i3qp.11.28).
vi.mock("../../payments/dues-scope", () => ({
  applyProfileLifecycle: vi.fn(
    async (
      tx: {
        select: (cols?: unknown) => { from: (t: unknown) => { where: (c?: never) => Promise<unknown[]> } };
        update: (t: unknown) => { set: (v: Record<string, unknown>) => { where: (c?: never) => Promise<unknown> } };
      },
      _orgId: string,
      scope: { eventId?: string },
    ) => {
      const view = scope.eventId ? schemaMock.eventMemberDuesStatus : schemaMock.memberDuesStatus;
      const [row] = (await tx.select().from(view).where()) as { hasPaidBaseDues?: boolean }[];
      if (row?.hasPaidBaseDues !== true) return false;
      await tx.update(schemaMock.profiles).set({ status: "active", role: "member" }).where();
      return true;
    },
  ),
}));
const linkInboxRefunds = vi.hoisted(() => vi.fn());
const resolveMarker = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../../payments/attribution-markers", () => ({
  flagPaymentMarker: vi.fn(async () => undefined),
  paymentMarkerKey: (prefix: string, paymentId: string) => `${prefix}:${paymentId}`,
  resolvePaymentMarker: resolveMarker,
}));
vi.mock("../../payments/refund-inbox", () => ({ linkInboxRefundsToPayment: linkInboxRefunds }));
// The reversal lookup itself is tested in reversal-guard.test.ts; here it is controlled per test.
const findReversal = vi.hoisted(() => vi.fn(async (): Promise<string | null> => null));
vi.mock("../../payments/reversal-guard", () => ({ findPaymentReversal: findReversal }));
vi.mock("drizzle-orm", () => drizzleMock);
vi.mock("../../contracts/dues", () => ({ PAYMENT_STATUSES: ["pending", "succeeded", "failed", "refunded"] }));
// Campaign attribution is unit-tested in dues-helpers.test.ts; here it is controlled per test.
// Default: no campaign, i.e. legacy annual activity.
const resolveAttribution = vi.hoisted(() =>
  vi.fn(async (_tx: unknown, _campaignId: string, _orgId: string) => ({
    eventId: null as string | null,
    unresolved: false,
  })),
);
vi.mock("./dues-helpers", async (importActual) => ({
  ...(await importActual<typeof import("./dues-helpers")>()),
  resolveGivebutterCampaignAttribution: resolveAttribution,
}));

const flagUnresolved = vi.hoisted(() => vi.fn(async () => undefined));
const resolveUnresolved = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("./event-attribution", () => ({
  flagUnresolvedAttribution: flagUnresolved,
  resolveUnresolvedAttribution: resolveUnresolved,
}));
// The revoke's row filter runs against Postgres in addon-rescope.integration.test.ts; here only its
// scope and its place in the transaction are checked.
const revokeCredits = vi.hoisted(() => vi.fn(async (_tx: unknown, _input: unknown): Promise<unknown[]> => []));
const logRevoked = vi.hoisted(() => vi.fn());
vi.mock("./addon-rescope", () => ({ revokeRescopedAddOnCredits: revokeCredits, logRevokedAddOnCredits: logRevoked }));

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
  givebutterCampaignId?: string | null;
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
  /** Returned by the payer's event participation lookup (event add-on credit). */
  participation?: { profileId: string };
  /** Ticket-linked dues lines on this payment (attendee re-check after settlement). */
  ticketLines?: { userId: string | null }[];
  /** Ticket lines still unresolved (no event, no year) — e.g. a ticket that beat its transaction. */
  unresolvedLines?: { id: string; description: string }[];
  /** Returned by the attendee lookup by profile id. */
  attendee?: { id: string; status: string };
  /** Annual and event dues-status view rows for the attendee. */
  duesStatus?: { hasPaidBaseDues: boolean };
  eventDuesStatus?: { hasPaidBaseDues: boolean };
}

const mentions = (condition: unknown, column: string): boolean => JSON.stringify(condition).includes(`"${column}"`);

function createDbMock(config: MockConfig) {
  const inserts: { table: unknown; values: Record<string, unknown> }[] = [];
  const updates: { table: unknown; values: Record<string, unknown> }[] = [];

  const selectRowsFor = (table: unknown, condition: unknown): Record<string, unknown>[] => {
    if (table === schemaMock.profiles) {
      if (mentions(condition, schemaMock.profiles.id)) return config.attendee ? [config.attendee] : [];
      if (isVariantQuery(condition)) return config.payerVariants ?? [];
      return config.payer ? [config.payer] : [];
    }
    if (table === schemaMock.payments) {
      // The FOR UPDATE re-read (lockPaymentRow) sees the row as committed at lock time.
      const row = config.lockedPayment ?? config.existingPayment ?? config.insertedPayment;
      return row ? [{ ...row }] : [];
    }
    if (table === schemaMock.duesPayments) {
      if (JSON.stringify(condition).includes('{"type":"isNull","left":"duesPayments.year"}')) {
        return config.unresolvedLines ?? [];
      }
      if (mentions(condition, schemaMock.duesPayments.givebutterTicketId)) {
        ticketLineConditions.push(condition);
        return config.ticketLines ?? [];
      }
      return config.existingDues ?? [];
    }
    if (table === schemaMock.memberDuesStatus) return config.duesStatus ? [config.duesStatus] : [];
    if (table === schemaMock.eventMemberDuesStatus) return config.eventDuesStatus ? [config.eventDuesStatus] : [];
    if (table === schemaMock.addOns) return config.addOnCandidates ?? [];
    if (table === schemaMock.feeTiers) return [];
    if (table === schemaMock.eventParticipations) return config.participation ? [config.participation] : [];
    return [];
  };

  const rowLocks: string[] = [];
  const ticketLineConditions: unknown[] = [];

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

  return { db: db as never, tx: builder, inserts, updates, rowLocks, ticketLineConditions };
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

  describe("ticket-attendee activation after settlement (both delivery orders)", () => {
    const pendingPayment = { id: "payment-1", orgId: "org-1", paymentStatus: "pending", givebutterCampaignId: null };
    const eventCampaign = { ...PAYMENT, data: { ...PAYMENT.data, campaign_id: "camp-event" } };
    const activations = (updates: { table: unknown; values: Record<string, unknown> }[]) =>
      updates.filter((u) => u.table === schemaMock.profiles);

    it("activates an approved attendee whose ticket arrived before the transaction", async () => {
      resolveAttribution.mockResolvedValueOnce({ eventId: "event-1", unresolved: false });
      const { db, updates } = createDbMock({
        payer: { id: "profile-1" },
        existingPayment: pendingPayment,
        existingDues: [{ id: "dues-1" }],
        ticketLines: [{ userId: "attendee-1" }],
        attendee: { id: "attendee-1", status: "approved" },
        eventDuesStatus: { hasPaidBaseDues: true },
      });

      const result = await processGivebutterPayment({ db }, eventCampaign, "org-1");

      expect(result).toMatchObject({ success: true, userId: "profile-1" });
      expect(updates.find((u) => u.table === schemaMock.duesPayments)?.values).toMatchObject({ eventId: "event-1" });
      expect(activations(updates)).toEqual([
        { table: schemaMock.profiles, values: { status: "active", role: "member" } },
      ]);
    });

    it("is idempotent when the transaction arrives first or replays after activation", async () => {
      const settled = { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" };
      // Transaction first: no ticket line yet, so nothing to activate (the ticket processor will).
      resolveAttribution.mockResolvedValueOnce({ eventId: "event-1", unresolved: false });
      const first = createDbMock({
        payer: { id: "profile-1" },
        insertedPayment: settled,
        eventDuesStatus: { hasPaidBaseDues: true },
      });
      await processGivebutterPayment({ db: first.db }, eventCampaign, "org-1");
      expect(activations(first.updates)).toEqual([]);

      // Replay after the ticket activated the attendee: already active, so no second write.
      resolveAttribution.mockResolvedValueOnce({ eventId: "event-1", unresolved: false });
      const replay = createDbMock({
        payer: { id: "profile-1" },
        existingPayment: settled,
        existingDues: [{ id: "dues-1" }],
        ticketLines: [{ userId: "attendee-1" }],
        attendee: { id: "attendee-1", status: "active" },
        eventDuesStatus: { hasPaidBaseDues: true },
      });
      await processGivebutterPayment({ db: replay.db }, eventCampaign, "org-1");
      expect(activations(replay.updates)).toEqual([]);
    });

    it("never activates a ticket attendee on an unresolved campaign", async () => {
      resolveAttribution.mockResolvedValueOnce({ eventId: null, unresolved: true });
      const { db, updates } = createDbMock({
        payer: { id: "profile-1" },
        existingPayment: pendingPayment,
        existingDues: [{ id: "dues-1" }],
        ticketLines: [{ userId: "attendee-1" }],
        attendee: { id: "attendee-1", status: "approved" },
        duesStatus: { hasPaidBaseDues: true },
        eventDuesStatus: { hasPaidBaseDues: true },
      });

      await processGivebutterPayment({ db }, eventCampaign, "org-1");

      expect(activations(updates)).toEqual([]);
    });

    it("attributes a ticket line the settlement payload does not list before activating", async () => {
      resolveAttribution.mockResolvedValueOnce({ eventId: "event-1", unresolved: false });
      const noLineItems = {
        ...eventCampaign,
        data: { ...eventCampaign.data, transactions: [{ ...PAYMENT.data.transactions[0], line_items: [] }] },
      };
      const { db, updates } = createDbMock({
        payer: { id: "profile-1" },
        existingPayment: pendingPayment,
        unresolvedLines: [{ id: "dues-ticket-1", description: "Camp Dues" }],
        ticketLines: [{ userId: "attendee-1" }],
        attendee: { id: "attendee-1", status: "approved" },
        eventDuesStatus: { hasPaidBaseDues: true },
      });

      await processGivebutterPayment({ db }, noLineItems, "org-1");

      const duesUpdates = updates.filter((u) => u.table === schemaMock.duesPayments);
      expect(duesUpdates).toEqual([
        { table: schemaMock.duesPayments, values: expect.objectContaining({ eventId: "event-1", year: null }) },
      ]);
      expect(activations(updates)).toHaveLength(1);
    });

    it("re-checks only ticket lines inside the settled scope", async () => {
      resolveAttribution.mockResolvedValueOnce({ eventId: "event-1", unresolved: false });
      const event = createDbMock({ payer: { id: "profile-1" }, existingPayment: pendingPayment });
      await processGivebutterPayment({ db: event.db }, eventCampaign, "org-1");
      expect(JSON.stringify(event.ticketLineConditions)).toContain(
        '{"type":"eq","left":"duesPayments.eventId","right":"event-1"}',
      );

      const annual = createDbMock({ payer: { id: "profile-1" }, existingPayment: pendingPayment });
      await processGivebutterPayment({ db: annual.db }, PAYMENT, "org-1");
      const annualCondition = JSON.stringify(annual.ticketLineConditions);
      expect(annualCondition).toContain('{"type":"isNull","left":"duesPayments.eventId"}');
      expect(annualCondition).toContain('{"type":"eq","left":"duesPayments.year","right":2026}');
    });

    it("activates a member attendee when a nonmember paid (annual scope)", async () => {
      const { db, updates } = createDbMock({
        existingPayment: pendingPayment,
        existingDues: [{ id: "dues-1" }],
        ticketLines: [{ userId: "attendee-1" }, { userId: "attendee-1" }, { userId: null }],
        attendee: { id: "attendee-1", status: "approved" },
        duesStatus: { hasPaidBaseDues: true },
      });

      const result = await processGivebutterPayment({ db }, PAYMENT, "org-1");

      expect(result).toMatchObject({ success: true, userId: null });
      expect(activations(updates)).toEqual([
        { table: schemaMock.profiles, values: { status: "active", role: "member" } },
      ]);
    });
  });

  describe("campaign attribution (ADR-129)", () => {
    const succeeded = { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" };
    const withCampaign = (campaignId?: string) => ({
      ...PAYMENT,
      data: { ...PAYMENT.data, ...(campaignId ? { campaign_id: campaignId } : {}) },
    });

    it("leaves an unmapped campaign unattributed: no annual dues year, tier, or add-on credit", async () => {
      resolveAttribution.mockResolvedValueOnce({ eventId: null, unresolved: true });
      const { db, inserts } = createDbMock({
        payer: { id: "profile-1" },
        insertedPayment: succeeded,
        addOnCandidates: [{ id: "addon-1", externalRef: "Swag Pack 2026" }],
      });

      await processGivebutterPayment({ db }, withCampaign("camp-unmapped"), "org-1");

      const duesInsert = inserts.find((i) => i.table === schemaMock.duesPayments);
      expect(duesInsert?.values).toMatchObject({ eventId: null, year: null });
      expect(duesInsert?.values.feeTierId ?? null).toBeNull();
      expect(inserts.some((i) => i.table === schemaMock.memberAddOns)).toBe(false);
      expect(resolveUnresolved).not.toHaveBeenCalled();
    });

    it("attributes a recorded non-ticket line a mapped replay omits, before closing the marker", async () => {
      resolveAttribution.mockResolvedValueOnce({ eventId: "event-1", unresolved: false });
      const mapped = withCampaign("camp-event");
      const omitted = {
        ...mapped,
        data: { ...mapped.data, transactions: [{ ...PAYMENT.data.transactions[0], line_items: [] }] },
      };
      const { db, updates } = createDbMock({
        payer: { id: "profile-1" },
        existingPayment: succeeded,
        // Recorded by an earlier unresolved delivery: a plain dues line, no ticket.
        unresolvedLines: [{ id: "dues-line-1", description: "Camp Dues" }],
      });
      let writesBeforeClose = -1;
      resolveUnresolved.mockImplementationOnce(async () => {
        writesBeforeClose = updates.length;
      });

      await processGivebutterPayment({ db }, omitted, "org-1");

      const lineIndex = updates.findIndex(
        (u) => u.table === schemaMock.duesPayments && u.values.eventId === "event-1" && u.values.year === null,
      );
      expect(lineIndex).toBeGreaterThanOrEqual(0);
      expect(resolveUnresolved).toHaveBeenCalledTimes(1);
      expect(lineIndex).toBeLessThan(writesBeforeClose);
    });

    it("attributes a replay that omits campaign_id from the campaign already stored on the payment", async () => {
      resolveAttribution.mockResolvedValueOnce({ eventId: "event-1", unresolved: false });
      const stored = { ...succeeded, givebutterCampaignId: "camp-stored" };
      const { db, tx, inserts } = createDbMock({
        payer: { id: "profile-1" },
        existingPayment: stored,
        participation: { profileId: "profile-1" },
        addOnCandidates: [{ id: "addon-1", externalRef: "Swag Pack 2026" }],
      });

      const result = await processGivebutterPayment({ db }, withCampaign(), "org-1");

      // Captured mock writes survive a thrown processor; a real transaction would roll them back.
      expect(result).toEqual({ success: true, userId: "profile-1" });
      expect(resolveAttribution).toHaveBeenCalledWith(tx, "camp-stored", "org-1");
      // A mapped campaign closes the marker an earlier unmapped delivery raised (playa-0i3qp.11.69).
      expect(resolveUnresolved).toHaveBeenCalledWith(tx, "org-1", stored.id);
      const duesInsert = inserts.find((i) => i.table === schemaMock.duesPayments);
      expect(duesInsert?.values).toMatchObject({ eventId: "event-1", year: null });
      const addOnCredit = inserts.find((i) => i.table === schemaMock.memberAddOns);
      expect(addOnCredit?.values).toMatchObject({
        memberId: "profile-1",
        addOnId: "addon-1",
        eventId: "event-1",
        year: null,
        status: "purchased",
      });
    });

    it("credits no event add-on when the payer has no participation in the attributed event", async () => {
      resolveAttribution.mockResolvedValueOnce({ eventId: "event-1", unresolved: false });
      const { db, inserts } = createDbMock({
        payer: { id: "profile-1" },
        existingPayment: { ...succeeded, givebutterCampaignId: "camp-stored" },
        addOnCandidates: [{ id: "addon-1", externalRef: "Swag Pack 2026" }],
      });

      const result = await processGivebutterPayment({ db }, withCampaign(), "org-1");

      expect(result).toMatchObject({ success: true, userId: "profile-1" });
      expect(inserts.some((i) => i.table === schemaMock.memberAddOns)).toBe(false);
    });

    it("prefers the incoming campaign over the stored one", async () => {
      const stored = { ...succeeded, givebutterCampaignId: "camp-stored" };
      const { db, tx } = createDbMock({ payer: { id: "profile-1" }, existingPayment: stored });

      await processGivebutterPayment({ db }, withCampaign("camp-new"), "org-1");

      expect(resolveAttribution).toHaveBeenCalledWith(tx, "camp-new", "org-1");
    });

    it("resolves attribution only after the org ownership check", async () => {
      const foreign = { id: "payment-1", orgId: "org-2", paymentStatus: "succeeded", givebutterCampaignId: "camp-x" };
      const { db } = createDbMock({ payer: { id: "profile-1" }, existingPayment: foreign });

      await expect(processGivebutterPayment({ db }, withCampaign(), "org-1")).resolves.toMatchObject({
        success: false,
        error: PAYMENT_ORG_MISMATCH_ERROR,
      });
      expect(resolveAttribution).not.toHaveBeenCalled();
    });
  });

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

  it("credits nothing for a payment a void or manual refund reversed, under its row lock", async () => {
    findReversal.mockResolvedValueOnce("already_reversed");
    const { db, inserts, updates, rowLocks } = createDbMock({
      payer: { id: "profile-1" },
      existingPayment: { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" },
      addOnCandidates: [{ id: "addon-1", externalRef: "Swag Pack 2026" }],
    });
    await expect(processGivebutterPayment({ db }, PAYMENT, "org-1")).resolves.toEqual({
      success: true,
      userId: "profile-1",
      skipped: "reversed",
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

  describe("add-on credits on a rescoped replay (playa-0i3qp.11.9)", () => {
    const succeeded = { id: "payment-1", orgId: "org-1", paymentStatus: "succeeded" };
    const replay = { ...PAYMENT, data: { ...PAYMENT.data, campaign_id: "camp-1" } };

    /** Records which writes the transaction made before the revoke ran. */
    function captureRevokeOrder(inserts: { table: unknown }[]) {
      const before: unknown[][] = [];
      revokeCredits.mockImplementationOnce(async () => {
        before.push(inserts.map((insert) => insert.table));
        return [];
      });
      return before;
    }

    it.each([
      ["moves to another event", { eventId: "event-2", unresolved: false }, { eventId: "event-2" }],
      ["becomes annual", { eventId: null, unresolved: false }, { eventId: null, year: 2026 }],
    ])(
      "revokes the old-scope credits, then credits the new scope, when attribution %s",
      async (_name, attribution, scope) => {
        resolveAttribution.mockResolvedValueOnce(attribution);
        const { db, tx, inserts } = createDbMock({
          payer: { id: "profile-1" },
          existingPayment: succeeded,
          participation: { profileId: "profile-1" },
          addOnCandidates: [{ id: "addon-1", externalRef: "Swag Pack 2026" }],
        });
        const before = captureRevokeOrder(inserts);

        expect(await processGivebutterPayment({ db }, replay, "org-1")).toEqual({ success: true, userId: "profile-1" });

        expect(revokeCredits).toHaveBeenCalledTimes(1);
        // Keyed on the top-level transaction id, the ref every credit and refund uses.
        expect(revokeCredits).toHaveBeenCalledWith(tx, {
          orgId: "org-1",
          transactionRef: "gb-txn-1",
          payerId: "profile-1",
          scope,
        });
        // After the dues rescope, before the new credit.
        expect(before[0]).toContain(schemaMock.duesPayments);
        expect(before[0]).not.toContain(schemaMock.memberAddOns);
        expect(inserts.find((i) => i.table === schemaMock.memberAddOns)?.values).toMatchObject({
          addOnId: "addon-1",
          eventId: scope.eventId,
          externalTransactionRef: "gb-txn-1",
        });
      },
    );

    it("logs the revoked credits only after the transaction commits (#2407 review)", async () => {
      const revoked = [{ memberAddOnId: "mao-1", revoke: "deleted" }];
      resolveAttribution.mockResolvedValueOnce({ eventId: null, unresolved: true });
      revokeCredits.mockResolvedValueOnce(revoked);
      flagUnresolved.mockImplementationOnce(async () => {
        // Still inside the transaction: nothing may be logged yet.
        expect(logRevoked).not.toHaveBeenCalled();
      });
      const { db } = createDbMock({ payer: { id: "profile-1" }, existingPayment: succeeded });

      await processGivebutterPayment({ db }, replay, "org-1");

      expect(logRevoked).toHaveBeenCalledWith(revoked);
    });

    it("logs no revoked credit when the transaction rolls back after the revoke (#2407 review)", async () => {
      resolveAttribution.mockResolvedValueOnce({ eventId: null, unresolved: true });
      revokeCredits.mockResolvedValueOnce([{ memberAddOnId: "mao-1", revoke: "deleted" }]);
      flagUnresolved.mockRejectedValueOnce(new Error("insert failed"));
      const { db } = createDbMock({ payer: { id: "profile-1" }, existingPayment: succeeded });

      expect(await processGivebutterPayment({ db }, replay, "org-1")).toMatchObject({ success: false });

      expect(revokeCredits).toHaveBeenCalledTimes(1);
      expect(logRevoked).not.toHaveBeenCalled();
    });

    it("revokes every credit and grants none when the replay becomes unresolved", async () => {
      resolveAttribution.mockResolvedValueOnce({ eventId: null, unresolved: true });
      const { db, tx, inserts } = createDbMock({
        payer: { id: "profile-1" },
        existingPayment: succeeded,
        addOnCandidates: [{ id: "addon-1", externalRef: "Swag Pack 2026" }],
      });
      const before = captureRevokeOrder(inserts);

      await processGivebutterPayment({ db }, replay, "org-1");

      expect(revokeCredits).toHaveBeenCalledWith(tx, {
        orgId: "org-1",
        transactionRef: "gb-txn-1",
        payerId: "profile-1",
        scope: null,
      });
      expect(before[0]).toContain(schemaMock.duesPayments);
      expect(revokeCredits.mock.invocationCallOrder[0]).toBeLessThan(flagUnresolved.mock.invocationCallOrder[0] ?? 0);
      expect(inserts.some((i) => i.table === schemaMock.memberAddOns)).toBe(false);
    });

    it("revokes for a payer with no profile too, since the payment's old credits may still stand", async () => {
      resolveAttribution.mockResolvedValueOnce({ eventId: "event-2", unresolved: false });
      const { db } = createDbMock({ existingPayment: succeeded });

      await processGivebutterPayment({ db }, replay, "org-1");

      expect(revokeCredits).toHaveBeenCalledWith(expect.anything(), {
        orgId: "org-1",
        transactionRef: "gb-txn-1",
        payerId: null,
        scope: { eventId: "event-2" },
      });
    });

    it("never revokes on a replay of a refunded payment", async () => {
      const { db } = createDbMock({
        payer: { id: "profile-1" },
        existingPayment: { ...succeeded, paymentStatus: "refunded" },
      });

      await processGivebutterPayment({ db }, replay, "org-1");

      expect(revokeCredits).not.toHaveBeenCalled();
    });
  });

  describe("unresolved campaign attribution (playa-0i3qp.11.4.2)", () => {
    const payment = { id: "payment-1", orgId: "org-1", paymentStatus: "pending", givebutterCampaignId: null };
    const duesPayload = {
      ...PAYMENT,
      data: {
        ...PAYMENT.data,
        campaign_id: "camp-x",
        transactions: [
          {
            ...PAYMENT.data.transactions[0],
            line_items: [
              { type: "item", description: "Base Dues 2026", price: 250, discount: 0, total: 250, quantity: 1 },
            ],
          },
        ],
      },
    };

    /** Run main's real classifier against the campaign's mapped tiers. */
    async function attributeFrom(tiers: { eventId: string | null }[]) {
      const actual = await vi.importActual<typeof import("./dues-helpers")>("./dues-helpers");
      const tierTx = { select: () => ({ from: () => ({ innerJoin: () => ({ where: async () => tiers }) }) }) };
      resolveAttribution.mockImplementationOnce((_tx, campaignId, orgId) =>
        actual.resolveGivebutterCampaignAttribution(tierTx as never, campaignId, orgId),
      );
    }

    it.each([
      ["an unmapped campaign", []],
      ["a campaign mapped to two events", [{ eventId: "event-1" }, { eventId: "event-2" }]],
      ["a campaign mixing event and annual tiers", [{ eventId: "event-1" }, { eventId: null }]],
    ])("records %s with no event, tier or year and flags it for an admin", async (_label, tiers) => {
      await attributeFrom(tiers);
      const { db, inserts } = createDbMock({ payer: { id: "profile-1" }, existingPayment: payment });

      await processGivebutterPayment({ db }, duesPayload, "org-1");

      expect(flagUnresolved).toHaveBeenCalledTimes(1);
      expect(flagUnresolved).toHaveBeenCalledWith(expect.anything(), {
        orgId: "org-1",
        paymentId: "payment-1",
        campaignId: "camp-x",
      });
      const dues = inserts.filter((insert) => insert.table === schemaMock.duesPayments);
      expect(dues).toHaveLength(1);
      expect(dues[0].values.year).toBeNull();
      expect(dues[0].values.eventId ?? null).toBeNull();
      expect(dues[0].values.feeTierId ?? null).toBeNull();
    });

    it("does not flag a campaign mapped to exactly one event", async () => {
      await attributeFrom([{ eventId: "event-1" }]);
      const { db } = createDbMock({ payer: { id: "profile-1" }, existingPayment: payment });

      await processGivebutterPayment({ db }, duesPayload, "org-1");

      expect(flagUnresolved).not.toHaveBeenCalled();
    });
  });
});
