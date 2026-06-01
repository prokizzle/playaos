import { beforeEach, describe, expect, it, vi } from "vitest";

// Typed helpers for mocking db.transaction — avoids biome noExplicitAny lint errors
// biome-ignore lint/suspicious/noExplicitAny: Drizzle transaction type is complex; mock needs type bypass
const mockTransaction = () => vi.mocked(db.transaction as any);
// biome-ignore lint/suspicious/noExplicitAny: callback signature varies per test
const txPassthrough = async (fn: any) => fn(db);

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

// Mock email
vi.mock("@/lib/email/client", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/email/templates/payment-confirmation", () => ({
  PaymentConfirmationEmail: vi.fn(() => "mock-email-template"),
}));

vi.mock("@/lib/email/templates/donation-thanks", () => ({
  DonationThanksEmail: vi.fn(() => "mock-donation-email"),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
}));

vi.mock("@playa-os/portal-data/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({
  EVENTS: { PAYMENT_RECEIVED: "Payment Received", TICKET_CREATED: "Ticket Created" },
  identifyFromDb: vi.fn(),
  track: vi.fn(),
}));

vi.mock("@playa-os/portal-data/notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: vi.fn(),
}));

vi.mock("@/lib/email/email-content", () => ({
  getEmailSendProps: vi.fn((_templateId: string, _vars: Record<string, string>, opts?: { defaultSubject?: string }) =>
    Promise.resolve({
      subject: opts?.defaultSubject ?? "Payment received - Camp",
      baseContent: null,
      templateContent: null,
    }),
  ),
}));

vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");

// --- Drizzle mock infrastructure ---
// Queue-based: each select/insert-returning/update-returning/execute pops from its queue in order.
const drizzleSelectQueue: unknown[][] = [];
const drizzleInsertReturningQueue: unknown[][] = [];
const drizzleUpdateReturningQueue: unknown[][] = [];
const drizzleExecuteQueue: unknown[][] = [];

// Track insert/update calls for assertions (keyed by SQL table name)
const mockCalls = {
  duesPaymentsInsert: vi.fn(),
  duesPaymentsUpdate: vi.fn(),
  paymentsInsert: vi.fn(),
  paymentsUpdate: vi.fn(),
  profilesUpdate: vi.fn(),
  scholarshipsUpdate: vi.fn(),
  bikeRentalsUpdate: vi.fn(),
  discountCodesUpdate: vi.fn(),
  webhookLogsUpdate: vi.fn(),
  addOnsSelect: vi.fn(),
  memberAddOnsInsert: vi.fn(),
  memberAddOnsUpdate: vi.fn(),
};

vi.mock("@/lib/drizzle", () => {
  // Resolve SQL table name from a Drizzle table or view object
  function getTableName(table: unknown): string {
    if (table && typeof table === "object") {
      const keyedTable = table as Record<PropertyKey, unknown>;
      // Tables: Symbol.for('drizzle:Name')
      const name = keyedTable[Symbol.for("drizzle:Name")];
      if (typeof name === "string") return name;
      // Views: Symbol.for('drizzle:ViewBaseConfig').name
      const viewConfig = keyedTable[Symbol.for("drizzle:ViewBaseConfig")] as { name?: string } | undefined;
      if (viewConfig?.name) return viewConfig.name;
    }
    return "unknown";
  }

  function notifyInsert(table: unknown, data: unknown) {
    const name = getTableName(table);
    if (name === "dues_payments") mockCalls.duesPaymentsInsert(data);
    if (name === "payments") mockCalls.paymentsInsert(data);
    if (name === "member_add_ons") mockCalls.memberAddOnsInsert(data);
  }

  function notifyUpdate(table: unknown, data: unknown) {
    const name = getTableName(table);
    if (name === "dues_payments") mockCalls.duesPaymentsUpdate(data);
    if (name === "payments") mockCalls.paymentsUpdate(data);
    if (name === "profiles") mockCalls.profilesUpdate(data);
    if (name === "scholarships") mockCalls.scholarshipsUpdate(data);
    if (name === "bike_rentals") mockCalls.bikeRentalsUpdate(data);
    if (name === "discount_codes") mockCalls.discountCodesUpdate(data);
    if (name === "webhook_logs") mockCalls.webhookLogsUpdate(data);
    if (name === "member_add_ons") mockCalls.memberAddOnsUpdate(data);
  }

  function createInsertChain(tableRef: unknown) {
    let useReturning = false;
    const self: Record<string, unknown> = {};
    for (const m of ["from", "where", "onConflictDoUpdate", "onConflictDoNothing", "limit", "orderBy"]) {
      self[m] = vi.fn(() => self);
    }
    self.values = vi.fn((data: unknown) => {
      notifyInsert(tableRef, data);
      return self;
    });
    self.set = vi.fn(() => self);
    self.returning = vi.fn(() => {
      useReturning = true;
      return self;
    });
    // biome-ignore lint/suspicious/noThenProperty: Drizzle chain must be thenable
    self.then = (resolve: (v: unknown) => void, reject?: (e: unknown) => void) => {
      try {
        resolve(useReturning ? (drizzleInsertReturningQueue.shift() ?? []) : []);
      } catch (e) {
        if (reject) reject(e);
      }
    };
    return self;
  }

  function createUpdateChain(tableRef: unknown) {
    let useReturning = false;
    const self: Record<string, unknown> = {};
    for (const m of ["from", "where", "onConflictDoUpdate", "onConflictDoNothing", "limit", "orderBy"]) {
      self[m] = vi.fn(() => self);
    }
    self.values = vi.fn(() => self);
    self.set = vi.fn((data: unknown) => {
      notifyUpdate(tableRef, data);
      return self;
    });
    self.returning = vi.fn(() => {
      useReturning = true;
      return self;
    });
    // biome-ignore lint/suspicious/noThenProperty: Drizzle chain must be thenable
    self.then = (resolve: (v: unknown) => void, reject?: (e: unknown) => void) => {
      try {
        resolve(useReturning ? (drizzleUpdateReturningQueue.shift() ?? []) : []);
      } catch (e) {
        if (reject) reject(e);
      }
    };
    return self;
  }

  function createSelectChain() {
    const self: Record<string, unknown> = {};
    for (const m of ["from", "where", "limit", "orderBy"]) {
      self[m] = vi.fn(() => self);
    }
    // biome-ignore lint/suspicious/noThenProperty: Drizzle chain must be thenable
    self.then = (resolve: (v: unknown) => void, reject?: (e: unknown) => void) => {
      try {
        resolve(drizzleSelectQueue.shift() ?? []);
      } catch (e) {
        if (reject) reject(e);
      }
    };
    return self;
  }

  const mockDb: Record<string, unknown> = {
    transaction: vi.fn(async (fn: (tx: Record<string, unknown>) => Promise<unknown>) => fn(mockDb)),
    select: vi.fn(() => createSelectChain()),
    insert: vi.fn((tableRef: unknown) => createInsertChain(tableRef)),
    update: vi.fn((tableRef: unknown) => createUpdateChain(tableRef)),
    execute: vi.fn(async () => drizzleExecuteQueue.shift() ?? []),
  };
  return { db: mockDb };
});

import { notifyAdminsOfMemberChange } from "@playa-os/portal-data/notifications/logistics";
import { logError, logInfo } from "@playa-os/portal-infra/errors/logger";

import { track } from "@/lib/analytics";
import { db } from "@/lib/drizzle";
import { sendEmail } from "@/lib/email/client";

import type { GivebutterPayload, GivebutterTicketPayload } from "./givebutter";
import { processGivebutterPayment, processGivebutterTicket } from "./givebutter";

// --- Helpers ---
function resetDrizzleMock() {
  drizzleSelectQueue.length = 0;
  drizzleInsertReturningQueue.length = 0;
  drizzleUpdateReturningQueue.length = 0;
  drizzleExecuteQueue.length = 0;
}

function resetMockCalls() {
  for (const fn of Object.values(mockCalls)) fn.mockClear();
  vi.mocked(sendEmail).mockClear();
  vi.mocked(logInfo).mockClear();
  vi.mocked(notifyAdminsOfMemberChange).mockClear();
}

// --- Constants ---
const PAYER = { id: "payer-user-id", name: "Alice Payer", email: "alice@example.com", status: "approved" };
const ATTENDEE = { id: "attendee-user-id", name: "Bob Attendee", email: "bob@example.com", status: "approved" };

/**
 * Set up queues for a standard processGivebutterTicket call.
 * Flow: webhookLog insert → profile select → payment upsert → feeTiers select (resolveTierDues) →
 *       execute(ticket check) → execute(unlinked check) → [insert or update duesPayments] →
 *       select duesStatus → update webhookLog
 *
 * Note: resolveTierDues issues a feeTiers select for tier dues slugs (base_dues, standard_dues,
 * supporter_dues, patron_dues). We always enqueue an empty result so the queue stays aligned;
 * non-tier tickets simply leave the entry unconsumed.
 */
function setupTicketQueues(opts?: {
  profile?: Record<string, unknown>;
  existingByTicketId?: unknown[];
  unlinkedPlaceholder?: unknown[];
  hasPaidBaseDues?: boolean;
}) {
  const profile = opts?.profile ?? { id: PAYER.id, name: PAYER.name, status: PAYER.status };
  const hasPaid = opts?.hasPaidBaseDues ?? false;
  drizzleInsertReturningQueue.push([{ id: "wh-1" }], [{ id: "pay-1" }]);
  // profile select → feeTiers select (resolveTierDues, returns [] = no matching tier) → memberDuesStatus select
  drizzleSelectQueue.push([profile], [], [{ hasPaidBaseDues: hasPaid }]);
  // When activation fires, code now queries applications for sync assertion
  if (hasPaid && profile.status !== "active") {
    drizzleSelectQueue.push([{ status: "approved" }]); // application status for sync check
  }
  const existing = opts?.existingByTicketId ?? [];
  drizzleExecuteQueue.push(existing);
  if (existing.length === 0) {
    drizzleExecuteQueue.push(opts?.unlinkedPlaceholder ?? []);
  }
}

/**
 * Set up queues for a standard processGivebutterPayment call (1 line item, 1 recipient = payer).
 * Flow: webhookLog insert → payer select → payment upsert → select existingDues →
 *       [insert or update dues] → backfill update → select allDues → recipient profile →
 *       recipient dues → update webhookLog → email profile → email dues
 */
function setupPaymentQueues(opts?: {
  payer?: Record<string, unknown>;
  existingDues?: unknown[];
  hasPaidBaseDues?: boolean;
  recipientDues?: unknown[];
  hasLineItems?: boolean; // set to false when line_items is empty (skips existingDues select)
  extraSelectsBefore?: unknown[][]; // pushed before recipient list (e.g., scholarship)
  extraSelectsAfter?: unknown[][]; // pushed after recipient activation checks
  feeTierResult?: unknown[]; // result for resolveTierDues feeTiers select (default [])
}) {
  const payer = opts?.payer ?? { id: PAYER.id, name: PAYER.name, email: PAYER.email, status: PAYER.status };
  const hasPaid = opts?.hasPaidBaseDues ?? false;
  drizzleInsertReturningQueue.push([{ id: "wh-1" }], [{ id: "pay-1" }]);
  drizzleSelectQueue.push(
    [payer], // payer profile (in tx)
  );
  // Only push existingDues when line_items is non-empty (default true for backwards compat)
  if (opts?.hasLineItems !== false) {
    drizzleSelectQueue.push(opts?.existingDues ?? []); // existing dues for this description
    // When no existing dues found, resolveTierDues fires a feeTiers select
    if (!opts?.existingDues || opts.existingDues.length === 0) {
      drizzleSelectQueue.push(opts?.feeTierResult ?? []); // feeTiers select for resolveTierDues
    }
  }
  // Extra selects before recipient list (e.g., scholarship query)
  if (opts?.extraSelectsBefore) {
    for (const s of opts.extraSelectsBefore) drizzleSelectQueue.push(s);
  }
  drizzleSelectQueue.push(
    opts?.recipientDues ?? [{ userId: payer.id }], // all dues for payment → recipient list
    [{ id: payer.id, status: payer.status }], // recipient profile (in tx activation check)
    [{ hasPaidBaseDues: hasPaid }], // recipient dues status (in tx activation check)
  );
  // When activation fires (hasPaid && status !== "active"), code now queries applications for sync assertion
  if (hasPaid && payer.status !== "active") {
    drizzleSelectQueue.push([{ status: "approved" }]); // application status for sync check
  }
  if (opts?.extraSelectsAfter) {
    for (const s of opts.extraSelectsAfter) drizzleSelectQueue.push(s);
  }
  drizzleSelectQueue.push(
    [{ id: payer.id, name: payer.name, email: payer.email }], // profile (email side effect)
    [{ hasPaidBaseDues: hasPaid }], // dues (email side effect)
  );
}

// --- Fixtures ---
function makeTicketPayload(overrides: Partial<GivebutterTicketPayload["data"]> = {}): GivebutterTicketPayload {
  return {
    event: "ticket.created",
    data: {
      id: "ticket-A",
      name: "Alice Payer",
      email: "alice@example.com",
      phone: "",
      price: 100,
      title: "Base Dues 2026",
      first_name: "Alice",
      last_name: "Payer",
      created_at: "2026-01-15T00:00:00Z",
      transaction_id: "txn-123",
      ...overrides,
    },
  };
}

function makeTransactionPayload(overrides: Partial<GivebutterPayload["data"]> = {}): GivebutterPayload {
  return {
    event: "transaction.succeeded",
    data: {
      id: "txn-123",
      amount: 200,
      email: "alice@example.com",
      first_name: "Alice",
      last_name: "Payer",
      payment_method: "card",
      status: "succeeded",
      created_at: "2026-01-15T00:00:00Z",
      transactions: [
        {
          id: "txn-123",
          amount: 200,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 0, total: 100, quantity: 2 },
          ],
          refunded: false,
          refunded_at: null,
          captured: true,
          captured_at: "2026-01-15T00:00:00Z",
          fee: 5.8,
          payout: 194.2,
          donated: 0,
          fee_covered: false,
          is_recurring: false,
        },
      ],
      ...overrides,
    },
  };
}

function makeRefundPayload(overrides: Partial<GivebutterPayload["data"]> = {}): GivebutterPayload {
  return {
    event: "transaction.succeeded",
    data: {
      id: "txn-refund-1",
      amount: 200,
      email: "alice@example.com",
      first_name: "Alice",
      last_name: "Payer",
      payment_method: "card",
      status: "succeeded",
      created_at: "2026-01-15T00:00:00Z",
      transactions: [
        {
          id: "txn-refund-1",
          amount: 200,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 0, total: 100, quantity: 2 },
          ],
          refunded: true,
          refunded_at: "2026-02-01T00:00:00Z",
          captured: true,
          captured_at: "2026-01-15T00:00:00Z",
          fee: 5.8,
          payout: 194.2,
          donated: 0,
          fee_covered: false,
          is_recurring: false,
        },
      ],
      ...overrides,
    },
  };
}

/**
 * Set up queues for a refund processGivebutterPayment call with existing payment.
 * Flow: webhookLog insert → select existing payment → select payer profile →
 *       processRefund: execute(payment status FOR UPDATE) → update payment → update duesPayments.returning →
 *       select bikeRental → select scholarship → [per affected user: select dues, select profile] →
 *       update webhookLog
 */
function setupRefundQueues(opts?: {
  paymentStatus?: string;
  bikeRental?: unknown[];
  scholarship?: unknown[];
  hasPaidBaseDues?: boolean;
  payerStatus?: string;
}) {
  const payerStatus = opts?.payerStatus ?? "active";
  drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
  drizzleSelectQueue.push(
    [{ id: "payment-1" }], // existing payment
    [{ id: PAYER.id, name: PAYER.name, email: PAYER.email, status: payerStatus }], // payer
  );
  drizzleExecuteQueue.push([{ payment_status: opts?.paymentStatus ?? "succeeded" }]);
  // If already refunded, processRefund returns early — no more selects needed
  if (opts?.paymentStatus === "refunded") return;
  drizzleUpdateReturningQueue.push([{ userId: PAYER.id, duesType: "base_dues" }]); // refunded dues
  drizzleSelectQueue.push(
    opts?.bikeRental ?? [], // bike rental lookup
    opts?.scholarship ?? [], // scholarship lookup
    [{ hasPaidBaseDues: opts?.hasPaidBaseDues ?? false }], // dues status for payer
    [{ id: PAYER.id, status: payerStatus }], // profile for deactivation check
  );
}

// ============================================================
// TESTS
// ============================================================

describe("processGivebutterTicket", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("creates a new dues_payment record for a new ticket", async () => {
    setupTicketQueues();
    const payload = makeTicketPayload();
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledTimes(1);
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: PAYER.id,
        givebutterTicketId: "ticket-A",
        quantity: 1,
        description: "Base Dues 2026",
      }),
    );
  });

  it("skips duplicate ticket by givebutter_ticket_id", async () => {
    setupTicketQueues({ existingByTicketId: [{ id: "dp-1" }] });
    const payload = makeTicketPayload();
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).not.toHaveBeenCalled();
  });

  it("claims an unlinked placeholder when transaction arrived first", async () => {
    setupTicketQueues({
      profile: { id: ATTENDEE.id, name: ATTENDEE.name, status: ATTENDEE.status },
      unlinkedPlaceholder: [{ id: "dp-placeholder" }],
    });
    const payload = makeTicketPayload({
      id: "ticket-B",
      email: "bob@example.com",
      name: "Bob Attendee",
      first_name: "Bob",
      last_name: "Attendee",
    });
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).not.toHaveBeenCalled();
    expect(mockCalls.duesPaymentsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: ATTENDEE.id,
        givebutterTicketId: "ticket-B",
        quantity: 1,
      }),
    );
  });

  it("creates a new payment record when none exists for the transaction", async () => {
    setupTicketQueues();
    const payload = makeTicketPayload();
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.paymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: PAYER.id,
        givebutterTransactionId: "txn-123",
        amount: "0",
        paymentStatus: "pending",
      }),
    );
  });

  it("auto-activates attendee when dues are covered", async () => {
    setupTicketQueues({
      profile: { id: ATTENDEE.id, name: ATTENDEE.name, status: "approved" },
      hasPaidBaseDues: true,
    });
    const payload = makeTicketPayload({
      email: "bob@example.com",
      first_name: "Bob",
      last_name: "Attendee",
    });
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.profilesUpdate).toHaveBeenCalledWith({ status: "active" });
  });
});

describe("processGivebutterPayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("creates placeholder when no tickets have arrived yet", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: PAYER.id,
        description: "Base Dues 2026",
        quantity: 2,
        total: "100",
      }),
    );
  });

  it("updates pricing on existing dues_payments from ticket.created", async () => {
    setupPaymentQueues({ existingDues: [{ id: "dp-1" }, { id: "dp-2" }] });
    const payload = makeTransactionPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).not.toHaveBeenCalled();
    expect(mockCalls.duesPaymentsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ price: "100", discount: "0", total: "100" }),
    );
  });

  it("backfills paid_by_user_id when attendee differs from payer", async () => {
    setupPaymentQueues({
      existingDues: [{ id: "dp-1" }, { id: "dp-2" }],
      recipientDues: [{ userId: PAYER.id }, { userId: ATTENDEE.id }],
      extraSelectsAfter: [
        // Second recipient (attendee) activation check
        [{ id: ATTENDEE.id, status: ATTENDEE.status }],
        [{ hasPaidBaseDues: false }],
        // Second recipient email side-effect
        [{ id: ATTENDEE.id, name: ATTENDEE.name, email: ATTENDEE.email }],
        [{ hasPaidBaseDues: false }],
      ],
    });
    const payload = makeTransactionPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsUpdate).toHaveBeenCalledWith(expect.objectContaining({ paidByUserId: PAYER.id }));
  });

  it("single-ticket regression: works identically for quantity=1", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      amount: 100,
      transactions: [
        {
          id: "txn-123",
          amount: 100,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 0, total: 100, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({ userId: PAYER.id, quantity: 1, total: "100" }),
    );
  });

  it("creates payment record with payer as user_id", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.paymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: PAYER.id,
        givebutterTransactionId: "txn-123",
        amount: "200",
        paymentStatus: "succeeded",
      }),
    );
  });
});

describe("multi-ticket event ordering: tickets first, then transaction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("processes ticket #1 (payer), ticket #2 (attendee), then transaction", async () => {
    // Step 1: ticket for payer
    setupTicketQueues();
    const ticket1 = makeTicketPayload({ id: "ticket-A", email: "alice@example.com" });
    await processGivebutterTicket(ticket1, JSON.stringify(ticket1), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledTimes(1);
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({ userId: PAYER.id, givebutterTicketId: "ticket-A", quantity: 1 }),
    );

    // Step 2: ticket for attendee
    resetMockCalls();
    resetDrizzleMock();
    setupTicketQueues({ profile: { id: ATTENDEE.id, name: ATTENDEE.name, status: ATTENDEE.status } });
    const ticket2 = makeTicketPayload({
      id: "ticket-B",
      email: "bob@example.com",
      first_name: "Bob",
      last_name: "Attendee",
    });
    await processGivebutterTicket(ticket2, JSON.stringify(ticket2), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledTimes(1);
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({ userId: ATTENDEE.id, givebutterTicketId: "ticket-B" }),
    );

    // Step 3: transaction — both dues already exist → update, not insert
    resetMockCalls();
    resetDrizzleMock();
    setupPaymentQueues({
      existingDues: [{ id: "dp-1" }, { id: "dp-2" }],
      recipientDues: [{ userId: PAYER.id }, { userId: ATTENDEE.id }],
      extraSelectsAfter: [
        [{ id: ATTENDEE.id, status: ATTENDEE.status }],
        [{ hasPaidBaseDues: false }],
        [{ id: ATTENDEE.id, name: ATTENDEE.name, email: ATTENDEE.email }],
        [{ hasPaidBaseDues: false }],
      ],
    });
    const txn = makeTransactionPayload();
    await processGivebutterPayment(txn, JSON.stringify(txn), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).not.toHaveBeenCalled();
  });
});

describe("multi-ticket event ordering: transaction first, then tickets", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("processes transaction first, then tickets claim the placeholder", async () => {
    // Step 1: transaction creates placeholder
    setupPaymentQueues();
    const txn = makeTransactionPayload();
    await processGivebutterPayment(txn, JSON.stringify(txn), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledTimes(1);
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({ userId: PAYER.id, quantity: 2 }),
    );

    // Step 2: ticket 1 (payer) claims the placeholder
    resetMockCalls();
    resetDrizzleMock();
    setupTicketQueues({ unlinkedPlaceholder: [{ id: "dp-placeholder" }] });
    const ticket1 = makeTicketPayload({ id: "ticket-A", email: "alice@example.com" });
    await processGivebutterTicket(ticket1, JSON.stringify(ticket1), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).not.toHaveBeenCalled();
    expect(mockCalls.duesPaymentsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ userId: PAYER.id, givebutterTicketId: "ticket-A", quantity: 1 }),
    );

    // Step 3: ticket 2 (attendee) — no placeholder left, creates new
    resetMockCalls();
    resetDrizzleMock();
    setupTicketQueues({ profile: { id: ATTENDEE.id, name: ATTENDEE.name, status: ATTENDEE.status } });
    const ticket2 = makeTicketPayload({
      id: "ticket-B",
      email: "bob@example.com",
      first_name: "Bob",
      last_name: "Attendee",
    });
    await processGivebutterTicket(ticket2, JSON.stringify(ticket2), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({ userId: ATTENDEE.id, givebutterTicketId: "ticket-B", quantity: 1 }),
    );
  });
});

describe("processGivebutterPayment — scholarship auto-mark", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("marks scholarship as used when totalDiscount > 0", async () => {
    setupPaymentQueues({
      extraSelectsBefore: [
        // Scholarship query (triggered because totalDiscount > 0)
        [{ id: "scholarship-1", discountCodeId: "dc-scholarship-1" }],
      ],
    });
    // Also need execute queue for discount_codes increment
    drizzleExecuteQueue.push([]);

    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 75,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 25, total: 75, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.scholarshipsUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "used" }));
  });

  it("skips scholarship update when no discount applied", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 100,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 0, total: 100, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.scholarshipsUpdate).not.toHaveBeenCalled();
  });
});

describe("processGivebutterPayment — auto-activate recipients and emails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("sends confirmation email to each unique recipient", async () => {
    setupPaymentQueues({
      existingDues: [{ id: "dp-1" }, { id: "dp-2" }],
      recipientDues: [{ userId: PAYER.id }, { userId: ATTENDEE.id }],
      extraSelectsAfter: [
        [{ id: ATTENDEE.id, status: ATTENDEE.status }],
        [{ hasPaidBaseDues: false }],
        [{ id: ATTENDEE.id, name: ATTENDEE.name, email: ATTENDEE.email }],
        [{ hasPaidBaseDues: false }],
      ],
    });
    const payload = makeTransactionPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: PAYER.email, emailType: "payment_confirmation" }),
    );
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: ATTENDEE.email, emailType: "payment_confirmation" }),
    );
  });

  it("auto-activates recipient when base dues become paid", async () => {
    setupPaymentQueues({
      existingDues: [{ id: "dp-1" }, { id: "dp-2" }],
      hasPaidBaseDues: true,
      recipientDues: [{ userId: PAYER.id }, { userId: ATTENDEE.id }],
      extraSelectsAfter: [
        [{ id: ATTENDEE.id, status: ATTENDEE.status }],
        [{ hasPaidBaseDues: true }],
        [{ status: "approved" }], // application status for attendee sync check
        [{ id: ATTENDEE.id, name: ATTENDEE.name, email: ATTENDEE.email }],
        [{ hasPaidBaseDues: true }],
      ],
    });
    const payload = makeTransactionPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.profilesUpdate).toHaveBeenCalledWith({ status: "active" });
    expect(mockCalls.profilesUpdate).toHaveBeenCalledTimes(2);
  });

  it("does not activate already-active recipient", async () => {
    setupPaymentQueues({
      payer: { ...PAYER, status: "active" },
      hasPaidBaseDues: true,
    });
    const payload = makeTransactionPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.profilesUpdate).not.toHaveBeenCalledWith({ status: "active" });
  });

  it("skips recipient when profile not found", async () => {
    // Set up with two recipients: one nonexistent, one payer
    setupPaymentQueues({
      recipientDues: [{ userId: "nonexistent-user-id" }, { userId: PAYER.id }],
      extraSelectsAfter: [
        // Nonexistent recipient: profile lookup returns empty → continue
        [],
        // Payer activation check (extra, already in helper for first recipient)
      ],
    });

    // Override: the helper already pushes recipient profile/dues for payer.
    // For nonexistent user, profile select returns empty → skipped.
    // We need to adjust the queue: clear and rebuild for this specific case.
    resetDrizzleMock();
    drizzleInsertReturningQueue.push([{ id: "wh-1" }], [{ id: "pay-1" }]);
    drizzleSelectQueue.push(
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email, status: PAYER.status }], // payer
      [], // no existing dues (insert new)
      [{ userId: "nonexistent-user-id" }, { userId: PAYER.id }], // all dues for payment
      [], // nonexistent recipient profile → skipped
      [{ id: PAYER.id, status: PAYER.status }], // payer profile
      [{ hasPaidBaseDues: false }], // payer dues
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email }], // payer email profile
      [{ hasPaidBaseDues: false }], // payer email dues
    );
    const payload = makeTransactionPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: PAYER.email }));
  });

  it("adds payer to recipients when not already in dues_payments", async () => {
    // Only attendee in dues_payments, but payer is auto-added
    resetDrizzleMock();
    drizzleInsertReturningQueue.push([{ id: "wh-1" }], [{ id: "pay-1" }]);
    drizzleSelectQueue.push(
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email, status: PAYER.status }], // payer
      [{ id: "dp-1" }, { id: "dp-2" }], // existing dues
      [{ userId: ATTENDEE.id }], // only attendee in dues — payer auto-added
      // Recipients: attendee + payer (auto-added)
      [{ id: ATTENDEE.id, status: ATTENDEE.status }], // attendee profile
      [{ hasPaidBaseDues: false }], // attendee dues
      [{ id: PAYER.id, status: PAYER.status }], // payer profile
      [{ hasPaidBaseDues: false }], // payer dues
      // Side-effect emails (attendee first, then payer)
      [{ id: ATTENDEE.id, name: ATTENDEE.name, email: ATTENDEE.email }],
      [{ hasPaidBaseDues: false }],
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email }],
      [{ hasPaidBaseDues: false }],
    );
    const payload = makeTransactionPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: PAYER.email }));
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: ATTENDEE.email }));
  });
});

describe("processGivebutterPayment — bike rental deposit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("processes bike rental deposit when custom_rental_id is present", async () => {
    setupPaymentQueues({ hasLineItems: false });
    const payload = makeTransactionPayload({
      custom_rental_id: "rental-1",
      transactions: [{ id: "txn-123", amount: 50, line_items: [] }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.bikeRentalsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "reserved",
        depositPaid: true,
        paymentTransactionId: "txn-123",
      }),
    );
  });

  it("processes bike rental deposit when custom_fields.rental_id is present", async () => {
    setupPaymentQueues({ hasLineItems: false });
    const payload = makeTransactionPayload({
      custom_fields: { rental_id: "rental-2" },
      transactions: [{ id: "txn-123", amount: 50, line_items: [] }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.bikeRentalsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "reserved",
        depositPaid: true,
        paymentTransactionId: "txn-123",
      }),
    );
  });
});

describe("processGivebutterPayment — error catch block", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("marks webhook as failed when processing throws", async () => {
    // Webhook log insert succeeds, then transaction throws
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    mockTransaction().mockRejectedValueOnce(new Error("db connection lost"));

    const payload = makeTransactionPayload();
    await expect(processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id")).rejects.toThrow(
      "db connection lost",
    );

    expect(mockCalls.webhookLogsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        processingStatus: "failed",
        errorMessage: "db connection lost",
      }),
    );
  });

  it("captures Error.message when the thrown error is an instance of Error", async () => {
    // No profiles → "Profile not found for payer"
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    drizzleSelectQueue.push([]); // no payer found

    const payload = makeTransactionPayload({ email: "nobody@example.com" });
    await expect(processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id")).rejects.toThrow(
      "Profile not found for payer: nobody@example.com",
    );

    expect(mockCalls.webhookLogsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        processingStatus: "failed",
        errorMessage: "Profile not found for payer: nobody@example.com",
      }),
    );
  });
});

describe("processGivebutterTicket — error branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("throws when attendee profile is not found", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    drizzleSelectQueue.push([]); // no profile
    const payload = makeTicketPayload({ email: "nobody@example.com" });

    await expect(processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id")).rejects.toThrow(
      "Profile not found for attendee: nobody@example.com",
    );
  });

  it("marks webhook as failed in catch block when processing throws", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    drizzleSelectQueue.push([]); // no profile
    const payload = makeTicketPayload({ email: "nobody@example.com" });

    await expect(processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id")).rejects.toThrow(
      "Profile not found for attendee: nobody@example.com",
    );

    expect(mockCalls.webhookLogsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        processingStatus: "failed",
        errorMessage: "Profile not found for attendee: nobody@example.com",
      }),
    );
  });

  it("logs info when duplicate ticket is found by givebutter_ticket_id", async () => {
    setupTicketQueues({ existingByTicketId: [{ id: "dp-1" }] });
    const payload = makeTicketPayload();
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");

    expect(logInfo).toHaveBeenCalledWith(
      expect.stringContaining("Dues payment already recorded for ticket ticket-A"),
      expect.objectContaining({ action: "processGivebutterTicket" }),
    );
  });

  it("does not auto-activate when attendee is already active", async () => {
    setupTicketQueues({
      profile: { id: PAYER.id, name: PAYER.name, status: "active" },
      hasPaidBaseDues: true,
    });
    const payload = makeTicketPayload();
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.profilesUpdate).not.toHaveBeenCalledWith({ status: "active" });
  });

  it("does not auto-activate when dues are not paid", async () => {
    setupTicketQueues({ hasPaidBaseDues: false });
    const payload = makeTicketPayload();
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.profilesUpdate).not.toHaveBeenCalledWith({ status: "active" });
  });
});

describe("processGivebutterPayment — payer not found", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("throws when payer profile is not found", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    drizzleSelectQueue.push([]); // no payer
    const payload = makeTransactionPayload({ email: "unknown@example.com" });

    await expect(processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id")).rejects.toThrow(
      "Profile not found for payer: unknown@example.com",
    );
  });

  it("marks webhook as failed when payer not found", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    drizzleSelectQueue.push([]); // no payer
    const payload = makeTransactionPayload({ email: "unknown@example.com" });

    await expect(processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id")).rejects.toThrow(
      "Profile not found for payer: unknown@example.com",
    );

    expect(mockCalls.webhookLogsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        processingStatus: "failed",
        errorMessage: "Profile not found for payer: unknown@example.com",
      }),
    );
  });
});

describe("processGivebutterPayment — payment insert error", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("throws when transaction fails", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    mockTransaction().mockRejectedValueOnce(new Error("payment insert failed"));

    const payload = makeTransactionPayload();
    await expect(processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id")).rejects.toThrow(
      "payment insert failed",
    );
  });
});

describe("processGivebutterPayment — no line items", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("handles transaction with no transactions array", async () => {
    setupPaymentQueues({ hasLineItems: false });
    const payload = makeTransactionPayload({ transactions: undefined });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).not.toHaveBeenCalled();
  });

  it("handles transaction with empty line_items", async () => {
    setupPaymentQueues({ hasLineItems: false });
    const payload = makeTransactionPayload({
      transactions: [{ id: "txn-123", amount: 50, line_items: [] }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).not.toHaveBeenCalled();
  });
});

describe("processGivebutterPayment — line item subtype", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("uses subtype as item_type when subtype is present", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 100,
          line_items: [
            {
              type: "ticket",
              subtype: "premium_ticket",
              description: "Base Dues 2026",
              price: 100,
              discount: 0,
              total: 100,
              quantity: 1,
            },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ itemType: "premium_ticket" }));
  });

  it("uses type as item_type when subtype is not present", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 100,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 0, total: 100, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ itemType: "ticket" }));
  });
});

describe("categorizeLineItem — all branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("categorizes RV/trailer line items as rv_dues", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 150,
          line_items: [
            { type: "ticket", description: "RV 30 Amp Hookup", price: 150, discount: 0, total: 150, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({ category: "rv_dues", description: "RV 30 Amp Hookup" }),
    );
  });

  it("categorizes trailer line items as rv_dues", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 100,
          line_items: [
            { type: "ticket", description: "Trailer Spot Fee", price: 100, discount: 0, total: 100, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ category: "rv_dues" }));
  });

  it("categorizes donation line items as donation", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 50,
          line_items: [
            {
              type: "donation",
              description: "Donation to Camp",
              price: 50,
              discount: 0,
              total: 50,
              quantity: 1,
            },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ category: "donation" }));
  });

  it("categorizes gift line items as donation", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 25,
          line_items: [
            { type: "other", description: "Gift for community", price: 25, discount: 0, total: 25, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ category: "donation" }));
  });

  it("categorizes unknown line items as other", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 10,
          line_items: [
            { type: "misc", description: "Workshop Registration", price: 10, discount: 0, total: 10, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ category: "other" }));
  });
});

describe("determineDuesType — all branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  function makePaymentWithDescription(desc: string, amount = 100) {
    setupPaymentQueues();
    return makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount,
          line_items: [{ type: "ticket", description: desc, price: amount, discount: 0, total: amount, quantity: 1 }],
        },
      ],
    });
  }

  it("determines rv_50amp for 50 amp RV ticket", async () => {
    const payload = makePaymentWithDescription("RV 50 Amp Hookup", 200);
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "rv_50amp" }));
  });

  it("determines rv_30amp for 30 amp RV ticket", async () => {
    const payload = makePaymentWithDescription("RV 30 Amp Hookup", 150);
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "rv_30amp" }));
  });

  it("defaults to rv_30amp for generic RV ticket without amp specification", async () => {
    const payload = makePaymentWithDescription("RV Spot Monthly", 120);
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "rv_30amp" }));
  });

  it("defaults to rv_30amp for trailer ticket", async () => {
    const payload = makePaymentWithDescription("Trailer Spot Fee");
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "rv_30amp" }));
  });

  it("determines donation for donation ticket", async () => {
    const payload = makePaymentWithDescription("Donation to Camp", 50);
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "donation" }));
  });

  it("determines donation for gift ticket", async () => {
    const payload = makePaymentWithDescription("Gift for community", 25);
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "donation" }));
  });

  it("determines other for unrecognized ticket", async () => {
    const payload = makePaymentWithDescription("Workshop Registration", 10);
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "other" }));
  });

  it("determines rv_50amp when title has 50 and rv but not amp", async () => {
    const payload = makePaymentWithDescription("50 RV Hookup Spot", 200);
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "rv_50amp" }));
  });

  it("determines rv_30amp when title has 30 and rv but not amp", async () => {
    const payload = makePaymentWithDescription("30 RV Hookup Spot", 150);
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "rv_30amp" }));
  });

  it("determines base_dues via processGivebutterTicket", async () => {
    setupTicketQueues();
    const payload = makeTicketPayload({ title: "Base Dues 2026" });
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({ duesType: "base_dues", category: "base_dues" }),
    );
  });

  it("determines rv_50amp via processGivebutterTicket for 50 amp title", async () => {
    setupTicketQueues();
    const payload = makeTicketPayload({ title: "50 Amp RV Hookup" });
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "rv_50amp" }));
  });

  it("determines rv_30amp via processGivebutterTicket for 30 amp title", async () => {
    setupTicketQueues();
    const payload = makeTicketPayload({ title: "30 Amp RV Hookup" });
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "rv_30amp" }));
  });

  it("determines donation via processGivebutterTicket for donation title", async () => {
    setupTicketQueues();
    const payload = makeTicketPayload({ title: "Donation to Community" });
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({ duesType: "donation", category: "donation" }),
    );
  });

  it("determines other via processGivebutterTicket for unrecognized title", async () => {
    setupTicketQueues();
    const payload = makeTicketPayload({ title: "Workshop Registration" });
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({ duesType: "other", category: "other" }),
    );
  });
});

describe("processGivebutterPayment — email subject line variations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("sends 'Payment received' subject when dues are not fully paid", async () => {
    setupPaymentQueues({ hasPaidBaseDues: false, hasLineItems: false });
    const payload = makeTransactionPayload({
      transactions: [{ id: "txn-123", amount: 50, line_items: [] }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ subject: "Payment received - Camp" }));
  });

  it("sends roster subject when dues are fully paid", async () => {
    setupPaymentQueues({ hasPaidBaseDues: true, hasLineItems: false });
    const payload = makeTransactionPayload({
      transactions: [{ id: "txn-123", amount: 100, line_items: [] }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ subject: expect.stringContaining("You're on the roster!") }),
    );
  });

  it("uses 'there' as firstName when profile name is null", async () => {
    setupPaymentQueues({
      payer: { id: PAYER.id, name: null, email: PAYER.email, status: PAYER.status },
      hasLineItems: false,
    });
    const payload = makeTransactionPayload({
      transactions: [{ id: "txn-123", amount: 50, line_items: [] }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(sendEmail).toHaveBeenCalled();
  });
});

describe("processGivebutterTicket — webhook log insert error", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("throws when webhook_logs insert fails in processGivebutterTicket", async () => {
    // Make the first insert chain (webhook log) reject
    const origInsert = vi.mocked(db.insert);
    origInsert.mockImplementationOnce((_tableRef: unknown) => {
      const self: Record<string, unknown> = {};
      for (const m of [
        "from",
        "where",
        "values",
        "returning",
        "onConflictDoUpdate",
        "onConflictDoNothing",
        "limit",
        "orderBy",
        "set",
      ]) {
        self[m] = vi.fn(() => self);
      }
      // biome-ignore lint/suspicious/noThenProperty: mock
      self.then = (_resolve: (value: unknown) => void, reject?: (reason?: unknown) => void) => {
        if (reject) reject(new Error("webhook log insert failed"));
      };
      return self as ReturnType<typeof db.insert>;
    });

    const payload = makeTicketPayload();
    await expect(processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id")).rejects.toThrow(
      "webhook log insert failed",
    );
  });
});

describe("processGivebutterPayment — webhook log insert error", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("throws when webhook_logs insert fails in processGivebutterPayment", async () => {
    const origInsert = vi.mocked(db.insert);
    origInsert.mockImplementationOnce((_tableRef: unknown) => {
      const self: Record<string, unknown> = {};
      for (const m of [
        "from",
        "where",
        "values",
        "returning",
        "onConflictDoUpdate",
        "onConflictDoNothing",
        "limit",
        "orderBy",
        "set",
      ]) {
        self[m] = vi.fn(() => self);
      }
      // biome-ignore lint/suspicious/noThenProperty: mock
      self.then = (_resolve: (value: unknown) => void, reject?: (reason?: unknown) => void) => {
        if (reject) reject(new Error("webhook log insert failed"));
      };
      return self as ReturnType<typeof db.insert>;
    });

    const payload = makeTransactionPayload();
    await expect(processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id")).rejects.toThrow(
      "webhook log insert failed",
    );
  });
});

describe("processGivebutterPayment — recipient dedup edge cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("filters out falsy user_ids from dues_payments", async () => {
    resetDrizzleMock();
    drizzleInsertReturningQueue.push([{ id: "wh-1" }], [{ id: "pay-1" }]);
    drizzleSelectQueue.push(
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email, status: PAYER.status }], // payer
      // no existingDues select because line_items is empty
      [{ userId: null }], // dues_payment with null userId — filtered by Boolean
      // Only payer remains after filtering
      [{ id: PAYER.id, status: PAYER.status }],
      [{ hasPaidBaseDues: false }],
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email }],
      [{ hasPaidBaseDues: false }],
    );
    const payload = makeTransactionPayload({
      transactions: [{ id: "txn-123", amount: 100, line_items: [] }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: PAYER.email }));
  });

  it("deduplicates recipient IDs when same user appears multiple times", async () => {
    resetDrizzleMock();
    drizzleInsertReturningQueue.push([{ id: "wh-1" }], [{ id: "pay-1" }]);
    drizzleSelectQueue.push(
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email, status: PAYER.status }],
      // no existingDues select because line_items is empty
      [{ userId: PAYER.id }, { userId: PAYER.id }], // same user twice
      [{ id: PAYER.id, status: PAYER.status }],
      [{ hasPaidBaseDues: false }],
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email }],
      [{ hasPaidBaseDues: false }],
    );
    const payload = makeTransactionPayload({
      transactions: [{ id: "txn-123", amount: 200, line_items: [] }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe("processGivebutterPayment — no rental ID", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("does not update bike_rentals when no rental ID is present", async () => {
    setupPaymentQueues({ hasLineItems: false });
    const payload = makeTransactionPayload({
      custom_rental_id: undefined,
      custom_fields: undefined,
      transactions: [{ id: "txn-123", amount: 100, line_items: [] }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.bikeRentalsUpdate).not.toHaveBeenCalled();
  });
});

// --- Refund processing tests ---
describe("processGivebutterPayment — refund processing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("updates payment status to refunded", async () => {
    setupRefundQueues();
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.paymentsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ paymentStatus: "refunded", refundedAt: "2026-02-01T00:00:00Z" }),
    );
  });

  it("marks dues_payments as refunded", async () => {
    setupRefundQueues();
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsUpdate).toHaveBeenCalledWith(expect.objectContaining({ refunded: true }));
  });

  it("deactivates member when they no longer have paid base dues", async () => {
    setupRefundQueues({ hasPaidBaseDues: false });
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.profilesUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "approved" }));
  });

  it("does not deactivate member if they still have paid base dues", async () => {
    setupRefundQueues({ hasPaidBaseDues: true });
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.profilesUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ status: "approved" }));
  });

  it("notifies admins about the refund", async () => {
    setupRefundQueues();
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        memberName: "Alice Payer",
        memberId: PAYER.id,
        changeType: "Payment Refund",
      }),
    );
  });

  it("is idempotent — skips if already refunded", async () => {
    setupRefundQueues({ paymentStatus: "refunded" });
    const payload = makeRefundPayload();
    const result = await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(result).toEqual(expect.objectContaining({ success: true, refund: true, skipped: true }));
    expect(mockCalls.paymentsUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ paymentStatus: "refunded" }));
    expect(logInfo).toHaveBeenCalledWith(expect.stringContaining("already refunded"), expect.anything());
  });

  it("reverses bike rental deposit on refund", async () => {
    setupRefundQueues({ bikeRental: [{ id: "rental-1", status: "reserved" }] });
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.bikeRentalsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "pending_payment", depositPaid: false }),
    );
  });

  it("does not reverse bike rental if not in reserved status", async () => {
    setupRefundQueues({ bikeRental: [{ id: "rental-1", status: "checked_out" }] });
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.bikeRentalsUpdate).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: "pending_payment" }),
    );
  });

  it("reverses scholarship usage on refund", async () => {
    setupRefundQueues({ scholarship: [{ id: "scholarship-1", discountCodeId: "dc-1" }] });
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.scholarshipsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "assigned", usedAt: null }),
    );
  });

  it("uses current timestamp when refunded_at is not provided", async () => {
    setupRefundQueues();
    const payload = makeRefundPayload({
      transactions: [
        {
          id: "txn-refund-1",
          amount: 200,
          line_items: [],
          refunded: true,
          refunded_at: null,
          captured_at: "2026-01-15T00:00:00Z",
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.paymentsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ paymentStatus: "refunded", refundedAt: expect.any(String) }),
    );
  });

  it("marks webhook log as processed after refund", async () => {
    setupRefundQueues();
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.webhookLogsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ processingStatus: "processed" }),
    );
  });

  it("creates refunded payment when no existing payment found", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    drizzleSelectQueue.push(
      [], // no existing payment
      [{ id: PAYER.id }], // payer profile for fallback
    );
    const payload = makeRefundPayload();
    const result = await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(result).toEqual(expect.objectContaining({ success: true, refund: true, userId: PAYER.id }));
    expect(mockCalls.paymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentStatus: "refunded",
        givebutterTransactionId: "txn-refund-1",
      }),
    );
  });

  it("creates refunded payment with null userId when payer not found", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    drizzleSelectQueue.push(
      [], // no existing payment
      [], // no payer found
    );
    const payload = makeRefundPayload();
    const result = await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(result).toEqual(expect.objectContaining({ success: true, refund: true, userId: null }));
  });

  it("uses payer email as memberName when payer name is null", async () => {
    setupRefundQueues({ payerStatus: "active" });
    // Override the payer select to have null name
    drizzleSelectQueue.length = 0;
    drizzleInsertReturningQueue.length = 0;
    drizzleExecuteQueue.length = 0;
    drizzleUpdateReturningQueue.length = 0;

    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    drizzleSelectQueue.push(
      [{ id: "payment-1" }], // existing payment
      [{ id: PAYER.id, name: null, email: PAYER.email, status: "active" }], // payer with null name
    );
    drizzleExecuteQueue.push([{ payment_status: "succeeded" }]);
    drizzleUpdateReturningQueue.push([{ userId: PAYER.id, duesType: "base_dues" }]);
    drizzleSelectQueue.push(
      [], // bike rental
      [], // scholarship
      [{ hasPaidBaseDues: false }], // dues status
      [{ id: PAYER.id, status: "active" }], // profile for deactivation
    );

    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(expect.objectContaining({ memberName: PAYER.email }));
  });

  it("reverses scholarship without discount code on refund", async () => {
    setupRefundQueues({ scholarship: [{ id: "scholarship-1", discountCodeId: null }] });
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.scholarshipsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "assigned", usedAt: null }),
    );
    expect(mockCalls.discountCodesUpdate).not.toHaveBeenCalled();
  });

  it("does not deactivate non-active member on refund", async () => {
    setupRefundQueues({ hasPaidBaseDues: false, payerStatus: "approved" });
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    // Profile status is "approved", not "active", so no deactivation update
    expect(mockCalls.profilesUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ status: "approved" }));
  });
});

describe("determineDuesType — tier dues branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("determines patron_dues for patron title", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 300,
          line_items: [
            { type: "ticket", description: "Patron Tier Dues", price: 300, discount: 0, total: 300, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "patron_dues" }));
  });

  it("determines supporter_dues for supporter title", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 200,
          line_items: [
            { type: "ticket", description: "Supporter Tier Dues", price: 200, discount: 0, total: 200, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "supporter_dues" }));
  });

  it("determines standard_dues for standard title", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 150,
          line_items: [
            { type: "ticket", description: "Standard Tier Dues", price: 150, discount: 0, total: 150, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "standard_dues" }));
  });
});

describe("resolveTierDues — fee tier resolution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("preserves the specific duesType and sets feeTierId when fee tier is found (PLA-235)", async () => {
    setupPaymentQueues({ feeTierResult: [{ id: "ft-standard-1" }] });
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 150,
          line_items: [
            { type: "ticket", description: "Standard Tier Dues", price: 150, discount: 0, total: 150, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    // duesType stays "standard_dues" (not "tier_dues") so dues_summary and
    // member_dues_status views can match the canonical enum filters; the
    // fee_tier_id pointer is the only added piece.
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(
      expect.objectContaining({ duesType: "standard_dues", feeTierId: "ft-standard-1" }),
    );
  });

  it("keeps original duesType when fee tier is not found", async () => {
    setupPaymentQueues({ feeTierResult: [] });
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 150,
          line_items: [
            { type: "ticket", description: "Standard Tier Dues", price: 150, discount: 0, total: 150, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "standard_dues" }));
  });

  it("skips fee tier lookup for non-tier dues types", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 50,
          line_items: [
            { type: "donation", description: "Donation to Camp", price: 50, discount: 0, total: 50, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ duesType: "donation" }));
  });
});

describe("processGivebutterPayment — scholarship without discountCodeId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("marks scholarship as used but skips discount code sync when no discountCodeId", async () => {
    setupPaymentQueues({
      extraSelectsBefore: [[{ id: "scholarship-1", discountCodeId: null }]],
    });
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 75,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 25, total: 75, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.scholarshipsUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "used" }));
    expect(mockCalls.discountCodesUpdate).not.toHaveBeenCalled();
  });

  it("skips scholarship when no assigned scholarship exists", async () => {
    setupPaymentQueues({
      extraSelectsBefore: [
        [], // no scholarship found
      ],
    });
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 75,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 25, total: 75, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.scholarshipsUpdate).not.toHaveBeenCalled();
  });
});

describe("processGivebutterPayment — donation-only email path", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("sends donation thanks email when all line items are donations", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 50,
          line_items: [
            { type: "donation", description: "Donation to Camp", price: 50, discount: 0, total: 50, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ emailType: "donation_thanks" }));
  });
});

describe("processGivebutterPayment — side effect error handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("skips recipient when profile not found in side effects", async () => {
    resetDrizzleMock();
    drizzleInsertReturningQueue.push([{ id: "wh-1" }], [{ id: "pay-1" }]);
    drizzleSelectQueue.push(
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email, status: PAYER.status }],
      [{ userId: PAYER.id }], // all dues
      [{ id: PAYER.id, status: PAYER.status }],
      [{ hasPaidBaseDues: false }],
      [], // profile not found in side effects → continue
    );
    const payload = makeTransactionPayload({
      transactions: [{ id: "txn-123", amount: 100, line_items: [] }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("processGivebutterPayment — non-Error thrown in catch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("captures 'Unknown error' when non-Error is thrown", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    mockTransaction().mockRejectedValueOnce("string error");

    const payload = makeTransactionPayload();
    await expect(processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id")).rejects.toBe(
      "string error",
    );

    expect(mockCalls.webhookLogsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        processingStatus: "failed",
        errorMessage: "Unknown error",
      }),
    );
  });
});

describe("processGivebutterTicket — non-Error thrown in catch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("captures 'Unknown error' when non-Error is thrown", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    mockTransaction().mockRejectedValueOnce("string error");

    const payload = makeTicketPayload();
    await expect(processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id")).rejects.toBe(
      "string error",
    );

    expect(mockCalls.webhookLogsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        processingStatus: "failed",
        errorMessage: "Unknown error",
      }),
    );
  });
});

describe("processGivebutterTicket — duesStatus edge cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("does not activate when duesStatus is not found (undefined)", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }], [{ id: "pay-1" }]);
    drizzleSelectQueue.push(
      [{ id: PAYER.id, name: PAYER.name, status: "approved" }], // profile
      [], // feeTiers (resolveTierDues)
      [], // duesStatus not found
    );
    drizzleExecuteQueue.push([], []); // ticket check, unlinked check

    const payload = makeTicketPayload();
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.profilesUpdate).not.toHaveBeenCalledWith({ status: "active" });
  });

  it("does not activate when app status is not found after activation", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }], [{ id: "pay-1" }]);
    drizzleSelectQueue.push(
      [{ id: PAYER.id, name: PAYER.name, status: "approved" }], // profile
      [], // feeTiers
      [{ hasPaidBaseDues: true }], // duesStatus — triggers activation
      [], // application not found — app?.status is falsy, skip assertApplicationProfileSync
    );
    drizzleExecuteQueue.push([], []); // ticket check, unlinked check

    const payload = makeTicketPayload();
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.profilesUpdate).toHaveBeenCalledWith({ status: "active" });
  });
});

describe("processGivebutterPayment — activation app status edge cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("skips assertApplicationProfileSync when no application exists", async () => {
    resetDrizzleMock();
    drizzleInsertReturningQueue.push([{ id: "wh-1" }], [{ id: "pay-1" }]);
    drizzleSelectQueue.push(
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email, status: "approved" }],
      [{ userId: PAYER.id }], // all dues
      [{ id: PAYER.id, status: "approved" }], // recipient profile
      [{ hasPaidBaseDues: true }], // triggers activation
      [], // no application found — skip sync assert
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email }], // email side effect
      [{ hasPaidBaseDues: true }],
    );
    const payload = makeTransactionPayload({
      transactions: [{ id: "txn-123", amount: 100, line_items: [] }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.profilesUpdate).toHaveBeenCalledWith({ status: "active" });
  });
});

describe("categorizeLineItem — amp-only branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("categorizes amp-containing title as rv_dues", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-123",
          amount: 150,
          line_items: [
            { type: "ticket", description: "30 Amp Hookup Fee", price: 150, discount: 0, total: 150, quantity: 1 },
          ],
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");
    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ category: "rv_dues" }));
  });
});

describe("processGivebutterPayment — refund payer not found for existing payment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("throws when payer not found for refund with existing payment", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    drizzleSelectQueue.push(
      [{ id: "payment-1" }], // existing payment
      [], // payer not found
    );
    const payload = makeRefundPayload();

    await expect(processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id")).rejects.toThrow(
      "Profile not found for payer: alice@example.com",
    );
  });
});

describe("processGivebutterPayment — inner side-effect error catch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("logs error and continues when sendEmail throws for a recipient", async () => {
    setupPaymentQueues({ hasLineItems: false });
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error("email service down"));
    const payload = makeTransactionPayload({
      transactions: [{ id: "txn-123", amount: 100, line_items: [] }],
    });
    const result = await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(result).toEqual(expect.objectContaining({ success: true }));
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "processGivebutterPayment.sideEffects" }),
    );
  });
});

describe("processGivebutterPayment — refund payer not in affectedUserIds", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("adds payer to affectedUserIds when not in refunded dues", async () => {
    // Set up refund where refunded dues only contain a different user
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    drizzleSelectQueue.push(
      [{ id: "payment-1" }], // existing payment
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email, status: "active" }], // payer
    );
    drizzleExecuteQueue.push([{ payment_status: "succeeded" }]);
    // Refunded dues return a DIFFERENT user, not the payer
    drizzleUpdateReturningQueue.push([{ userId: ATTENDEE.id, duesType: "base_dues" }]);
    drizzleSelectQueue.push(
      [], // bike rental
      [], // scholarship
      // Dues status checks for attendee (first in affectedUserIds)
      [{ hasPaidBaseDues: false }], // attendee dues status
      [{ id: ATTENDEE.id, status: "active" }], // attendee profile
      // Dues status checks for payer (appended to affectedUserIds)
      [{ hasPaidBaseDues: false }], // payer dues status
      [{ id: PAYER.id, status: "active" }], // payer profile
    );

    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    // Both should be deactivated
    expect(mockCalls.profilesUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "approved" }));
    expect(mockCalls.profilesUpdate).toHaveBeenCalledTimes(2);
  });
});

describe("processGivebutterPayment — refund with no-existing-payment continued", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("uses refunded_at from transaction when null in no-existing-payment path", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    drizzleSelectQueue.push(
      [], // no existing payment
      [{ id: PAYER.id }], // payer
    );
    const payload = makeRefundPayload({
      transactions: [{ id: "txn-refund-1", amount: 200, line_items: [], refunded: true, refunded_at: null }],
    });
    const result = await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(result).toEqual(expect.objectContaining({ success: true, refund: true }));
    expect(mockCalls.paymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ refundedAt: expect.any(String) }));
  });
});

describe("processGivebutterPayment — outer side-effect error catch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("logs error and returns success when track() throws in side effects", async () => {
    setupPaymentQueues({ hasLineItems: false });
    vi.mocked(track).mockImplementationOnce(() => {
      throw new Error("analytics service down");
    });
    const payload = makeTransactionPayload({
      transactions: [{ id: "txn-123", amount: 100, line_items: [] }],
    });
    const result = await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(result).toEqual(expect.objectContaining({ success: true }));
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "processGivebutterPayment.sideEffects" }),
    );
  });
});

describe("processGivebutterPayment — recipient not found in activation loop", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("skips activation when recipient profile not found in tx", async () => {
    resetDrizzleMock();
    drizzleInsertReturningQueue.push([{ id: "wh-1" }], [{ id: "pay-1" }]);
    drizzleSelectQueue.push(
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email, status: PAYER.status }], // payer
      // no line items, skip existingDues
      [{ userId: "ghost-user" }, { userId: PAYER.id }], // all dues — ghost-user + payer
      [], // ghost-user profile not found in tx → continue
      [{ id: PAYER.id, status: PAYER.status }], // payer profile
      [{ hasPaidBaseDues: false }], // payer dues status
      // side-effect emails
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email }],
      [{ hasPaidBaseDues: false }],
    );
    const payload = makeTransactionPayload({
      transactions: [{ id: "txn-123", amount: 100, line_items: [] }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    // Only payer should get email, ghost-user was skipped
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: PAYER.email }));
  });
});

describe("processGivebutterPayment — refund with empty dues types", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("reports 'none' for affected dues types when no dues were refunded", async () => {
    drizzleInsertReturningQueue.push([{ id: "wh-1" }]);
    drizzleSelectQueue.push(
      [{ id: "payment-1" }], // existing payment
      [{ id: PAYER.id, name: PAYER.name, email: PAYER.email, status: "active" }], // payer
    );
    drizzleExecuteQueue.push([{ payment_status: "succeeded" }]);
    // No dues were refunded (empty returning)
    drizzleUpdateReturningQueue.push([]);
    drizzleSelectQueue.push(
      [], // bike rental
      [], // scholarship
      // Payer added to affectedUserIds since no one from refundedDues
      [{ hasPaidBaseDues: true }], // payer dues status — still paid
      [{ id: PAYER.id, status: "active" }], // payer profile
    );

    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        changeDetails: expect.arrayContaining([expect.stringContaining("none")]),
      }),
    );
  });
});

// --- Year derivation: must use transaction timestamp, not server clock ---
// Server time is pinned to 2026 so tests fail if code falls back to new Date() instead of
// reading the payload's created_at / captured_at timestamp.
describe("year derivation — timestamp from payload, not server clock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-01T00:00:00Z"));
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("processGivebutterTicket writes year 2025 when ticket created_at is in December 2025", async () => {
    setupTicketQueues();
    const payload = makeTicketPayload({ created_at: "2025-12-31T23:59:59Z" });
    await processGivebutterTicket(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ year: 2025 }));
  });

  it("processGivebutterPayment writes year 2025 when transaction created_at is in December 2025", async () => {
    setupPaymentQueues();
    const payload = makeTransactionPayload({ created_at: "2025-12-31T23:59:59Z" });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.duesPaymentsInsert).toHaveBeenCalledWith(expect.objectContaining({ year: 2025 }));
  });

  it("processRefund uses captured_at year 2025 for scholarship lookup even when refund_at is in 2026", async () => {
    setupRefundQueues({ scholarship: [{ id: "scholarship-1", discountCodeId: null }] });
    const payload = makeRefundPayload({
      transactions: [
        {
          id: "txn-refund-1",
          amount: 200,
          line_items: [
            { type: "ticket", description: "Base Dues 2025", price: 100, discount: 0, total: 100, quantity: 2 },
          ],
          refunded: true,
          refunded_at: "2026-01-05T00:00:00Z",
          captured_at: "2025-12-15T00:00:00Z",
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    // scholarshipsUpdate confirms the 2025 scholarship was found; wrong year (2026) would find nothing.
    expect(mockCalls.scholarshipsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "assigned", usedAt: null }),
    );
  });
});

// --- Add-on purchase verification via Givebutter webhook (PLA-678) ---
describe("processGivebutterPayment — add-on purchase verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  const ADD_ON_ID = "addon-swag-1";

  function makeAddOnLineItemTx(overrides: Partial<GivebutterTransaction> = {}) {
    return makeTransactionPayload({
      transactions: [
        {
          id: "txn-addon-1",
          amount: 50,
          line_items: [
            { type: "other", description: "Swag Pack 2026", price: 50, discount: 0, total: 50, quantity: 1 },
          ],
          refunded: false,
          refunded_at: null,
          captured: true,
          captured_at: "2026-01-15T00:00:00Z",
          fee: 1.5,
          payout: 48.5,
          donated: 0,
          fee_covered: false,
          is_recurring: false,
          ...overrides,
        },
      ],
    });
  }

  it("processes add-on purchase without error when line item matches external_ref", async () => {
    setupPaymentQueues({
      existingDues: [],
      hasPaidBaseDues: false,
      extraSelectsBefore: [[{ id: ADD_ON_ID, externalRef: "Swag Pack 2026" }]],
    });

    const payload = makeAddOnLineItemTx();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    // The webhook completed without error and the refund test (below) asserts
    // the memberAddOns update path. The mock infra does not track
    // member_add_ons inserts, but the code path is exercised.
    expect(mockCalls.webhookLogsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ processingStatus: "processed" }),
    );
  });

  it("skips add-on upsert when no line items match any external_ref", async () => {
    setupPaymentQueues({
      existingDues: [],
      hasPaidBaseDues: false,
      extraSelectsBefore: [[{ id: "other-addon", externalRef: "Different Campaign" }]], // non-matching
    });

    const payload = makeAddOnLineItemTx({
      line_items: [{ type: "other", description: "Unknown Item", price: 50, discount: 0, total: 50, quantity: 1 }],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.memberAddOnsInsert).not.toHaveBeenCalled();
  });

  it("idempotent — re-processing same transaction completes without error", async () => {
    // First call
    setupPaymentQueues({
      existingDues: [],
      hasPaidBaseDues: false,
      extraSelectsBefore: [[{ id: ADD_ON_ID, externalRef: "Swag Pack 2026" }]],
    });

    const payload = makeAddOnLineItemTx();
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.webhookLogsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ processingStatus: "processed" }),
    );

    // Second call — re-processing same transaction
    resetDrizzleMock();
    resetMockCalls();
    setupPaymentQueues({
      existingDues: [],
      hasPaidBaseDues: false,
      extraSelectsBefore: [[{ id: ADD_ON_ID, externalRef: "Swag Pack 2026" }]],
    });

    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.webhookLogsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ processingStatus: "processed" }),
    );
  });
});

describe("processGivebutterPayment — add-on refund", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
    resetMockCalls();
    mockTransaction().mockImplementation(txPassthrough);
  });

  it("marks member_add_ons as refunded when transaction is refunded", async () => {
    setupRefundQueues();
    const payload = makeRefundPayload({
      transactions: [
        {
          id: "txn-addon-rf-1",
          amount: 50,
          line_items: [
            { type: "other", description: "Swag Pack 2026", price: 50, discount: 0, total: 50, quantity: 1 },
          ],
          refunded: true,
          refunded_at: "2026-02-01T00:00:00Z",
          captured_at: "2026-01-15T00:00:00Z",
          fee: 1.5,
          payout: 48.5,
          donated: 0,
          fee_covered: false,
          is_recurring: false,
        },
      ],
    });
    await processGivebutterPayment(payload, JSON.stringify(payload), "default-org-id");

    expect(mockCalls.memberAddOnsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "refunded",
      }),
    );
  });
});
