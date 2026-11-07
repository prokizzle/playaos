import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * recordRefund covers the PLA-1130 gate: a refund against a Givebutter payment may only be
 * mirrored locally once Givebutter itself shows a refunded line. These tests drive the real
 * `requireVerifiedGivebutterRefund` — only the HTTP client is stubbed — so the verification
 * semantics are exercised rather than restated.
 *
 * `actions.test.ts` mocks `dbAdmin` as a Proxy that throws on anything but `query`, which is
 * what proves the finance gate short-circuits before touching the database. recordRefund needs
 * a real select/transaction surface, so it gets its own file rather than weakening that one.
 */

const GIVEBUTTER_REFUNDED_AT = "2026-04-23T10:00:00.000Z";
const NOW = new Date("2026-08-19T12:00:00.000Z");

interface ChainCall {
  method: string;
  args: unknown[];
}

interface QueryChain<T> extends PromiseLike<T> {
  from: (...args: unknown[]) => QueryChain<T>;
  innerJoin: (...args: unknown[]) => QueryChain<T>;
  leftJoin: (...args: unknown[]) => QueryChain<T>;
  where: (...args: unknown[]) => QueryChain<T>;
  limit: (...args: unknown[]) => QueryChain<T>;
}

const h = vi.hoisted(() => {
  /**
   * Drizzle builders are thenable, so every stage returns the chain and `await` resolves rows.
   * Each stage is recorded so a test can assert the shape of the query, not just its result —
   * otherwise "returns no row" would pass even if the query stopped filtering by member.
   */
  function queryChain<T>(getRows: () => T, calls: ChainCall[]): QueryChain<T> {
    const chain: Partial<QueryChain<T>> = {};
    const step =
      (method: string) =>
      (...args: unknown[]) => {
        calls.push({ method, args });
        return chain as QueryChain<T>;
      };
    chain.from = step("from");
    chain.innerJoin = step("innerJoin");
    chain.leftJoin = step("leftJoin");
    chain.where = step("where");
    chain.limit = step("limit");
    // Drizzle query builders are thenable; the code under test awaits the chain directly.
    // biome-ignore lint/suspicious/noThenProperty: intentional thenable stub
    chain.then = (onfulfilled, onrejected) => Promise.resolve(getRows()).then(onfulfilled, onrejected);
    return chain as QueryChain<T>;
  }

  const state = {
    /** Rows returned by the org+member-scoped pre-flight lookup in recordRefund. */
    preflightRows: [] as Array<{ givebutterTransactionId: string | null }>,
    ledgerRows: [] as unknown[],
    refundableOptions: [] as unknown[],
    /** FIFO queue for `tx.execute` — drizzle-orm/postgres-js returns rows as a plain array. */
    executeResults: [] as unknown[][],
    /** The rendered scope the token re-authorizes to (ADR-132); annual unless a test sets eventId. */
    scope: { eventId: undefined as string | undefined },
    /** Post-refund status on the annual ledger and on the event ledger. */
    paymentStatus: "unpaid",
    eventPaymentStatus: "unpaid",
    preflightCalls: [] as ChainCall[],
  };

  const mockPreflightSelect = vi.fn(() => queryChain(() => state.preflightRows, state.preflightCalls));
  const mockTxSelect = vi.fn(() => queryChain(() => state.ledgerRows, []));
  const mockTxExecute = vi.fn(() => Promise.resolve(state.executeResults.shift() ?? []));
  const mockTxProfileFindFirst = vi.fn();

  const mockInsertReturning = vi.fn(() => Promise.resolve([{ id: "refund-payment-1" }]));
  const mockInsertValues = vi.fn(() => {
    const result = {
      returning: mockInsertReturning,
      // The dues insert awaits `.values()` directly; the payment insert chains `.returning()`.
      // biome-ignore lint/suspicious/noThenProperty: intentional thenable stub
      then: (onfulfilled?: ((value: unknown) => unknown) | null, onrejected?: ((reason: unknown) => unknown) | null) =>
        Promise.resolve(undefined).then(onfulfilled, onrejected),
    };
    return result;
  });
  const mockInsert = vi.fn(() => ({ values: mockInsertValues }));

  const mockUpdateWhere = vi.fn(() => Promise.resolve(undefined));
  const mockUpdateSet = vi.fn(() => ({ where: mockUpdateWhere }));
  const mockUpdate = vi.fn(() => ({ set: mockUpdateSet }));

  const mockTransaction = vi.fn(async (fn: (tx: unknown) => Promise<void>) =>
    fn({
      query: { profiles: { findFirst: mockTxProfileFindFirst } },
      execute: mockTxExecute,
      select: mockTxSelect,
      insert: mockInsert,
      update: mockUpdate,
    }),
  );

  const mockGetTransaction = vi.fn();

  return {
    state,
    mockPreflightSelect,
    mockTxSelect,
    mockTxExecute,
    mockTxProfileFindFirst,
    mockInsert,
    mockInsertValues,
    mockInsertReturning,
    mockUpdate,
    mockUpdateSet,
    mockUpdateWhere,
    mockTransaction,
    mockGetTransaction,
    mockGivebutterClient: vi.fn(function GivebutterClientStub() {
      return { getTransaction: mockGetTransaction };
    }),
    mockGetGivebutterSecrets: vi.fn(),
    mockRequireReconciliationScope: vi.fn(),
    mockBuildRefundablePaymentOptions: vi.fn(() => state.refundableOptions),
    mockTrack: vi.fn(),
    mockLogInfo: vi.fn(),
    mockInvalidatePayments: vi.fn(),
    mockInvalidateProfiles: vi.fn(),
    // Answers per ledger, so a test can make the annual ledger read unpaid while the event is paid.
    mockMayChangeLifecycle: vi.fn(),
    mockIsDuesPaid: vi.fn(
      async (_tx: unknown, _orgId: string, _userId: string, scope: { eventId?: string }) =>
        (scope.eventId ? state.eventPaymentStatus : state.paymentStatus) === "paid",
    ),
  };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: h.mockPreflightSelect,
    transaction: h.mockTransaction,
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: vi.fn() }));
vi.mock("@playa-os/portal-auth/roles", () => ({ profileHasAdminRole: vi.fn() }));

vi.mock("@/lib/finance-payments-scope", () => ({
  requireFinanceReconciliationScope: h.mockRequireReconciliationScope,
  requireFinancePaymentsScope: vi.fn(),
  toPaymentScope: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" && scope.event ? { year: scope.year, eventId: scope.event.id } : { year: scope.year },
}));

vi.mock("@playa-os/portal-data/payments/admin", () => ({ applyAdminPaymentOperation: vi.fn() }));

vi.mock("@playa-os/portal-data/payments/dues-scope", () => ({
  isDuesPaid: h.mockIsDuesPaid,
  mayChangeProfileLifecycle: h.mockMayChangeLifecycle,
}));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { REFUND_RECORDED: "refund_recorded", MANUAL_PAYMENT_RECORDED: "manual_payment_recorded" },
  track: h.mockTrack,
}));

vi.mock("@playa-os/portal-data/billing/refund-ledger", () => ({
  buildRefundablePaymentOptions: h.mockBuildRefundablePaymentOptions,
}));

vi.mock("@playa-os/portal-data/givebutter/client", () => ({
  GivebutterClient: h.mockGivebutterClient,
}));

vi.mock("@playa-os/portal-data/givebutter/credentials", () => ({
  getGivebutterSecrets: h.mockGetGivebutterSecrets,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminPayments: h.mockInvalidatePayments, adminProfiles: h.mockInvalidateProfiles },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logInfo: h.mockLogInfo }));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
}));

import { duesPayments, payments } from "@playa-os/db/schema";

import { recordRefund } from "./actions";

/**
 * Pull the bound values out of a drizzle condition tree so a test can assert what a query is
 * actually filtered by. Drizzle wraps each bound value in a `Param` carried on `queryChunks`.
 */
function boundValues(node: unknown, collected: unknown[] = []): unknown[] {
  if (node === null || typeof node !== "object") return collected;
  if (Array.isArray(node)) {
    for (const item of node) boundValues(item, collected);
    return collected;
  }
  const record = node as Record<string, unknown>;
  if ("value" in record && (record.value === null || typeof record.value !== "object")) {
    collected.push(record.value);
  }
  for (const key of ["queryChunks", "chunks", "conditions", "left", "right"]) {
    if (key in record) boundValues(record[key], collected);
  }
  return collected;
}

function preflightCall(method: string) {
  return h.state.preflightCalls.find((call) => call.method === method);
}

function refundFormData(overrides: Record<string, string | null> = {}) {
  const base: Record<string, string> = {
    member_id: "member-1",
    original_payment_id: "pay-1",
    amount: "25",
    reason: "Duplicate charge",
    notes: "  refunded at the gate  ",
  };
  const formData = new FormData();
  for (const [key, value] of Object.entries({ ...base, ...overrides })) {
    if (value !== null) formData.set(key, value);
  }
  return formData;
}

/** A refundable option shaped like buildRefundablePaymentOptions' output. */
function refundableOption(overrides: Record<string, unknown> = {}) {
  return {
    paymentId: "pay-1",
    memberId: "member-1",
    description: "Base dues",
    paymentDate: "2026-04-01T00:00:00.000Z",
    paymentMethod: "card",
    payerName: "Ada Member",
    originalAmount: 100,
    refundedAmount: 0,
    remainingRefundable: 100,
    ...overrides,
  };
}

/** The Givebutter REST resource: line items live under `transactions`, each carrying `refunded`. */
function givebutterTransaction(lines: Array<{ refunded?: boolean; refunded_at?: string | null }> | undefined) {
  return {
    id: "gb-txn-1",
    amount: 100,
    status: "succeeded",
    created_at: "2026-04-01T00:00:00.000Z",
    ...(lines === undefined ? {} : { transactions: lines.map((line, index) => ({ id: `line-${index}`, ...line })) }),
  };
}

/** Post-refund status on the annual ledger; the `tx.execute` queue only serves the FOR UPDATE lock. */
function setPaymentStatus(paymentStatus: string) {
  h.state.paymentStatus = paymentStatus;
  h.state.executeResults = [[]];
}

function insertedPaymentValues() {
  return h.mockInsertValues.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
}

function insertedDuesValues() {
  return h.mockInsertValues.mock.calls[1]?.[0] as Record<string, unknown> | undefined;
}

describe("recordRefund", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);

    h.mockRequireReconciliationScope.mockImplementation(async () => ({
      orgId: "org-1",
      profileId: "admin-1",
      scope: h.state.scope.eventId
        ? { kind: "event", year: 2026, event: { id: h.state.scope.eventId, status: "archived" } }
        : { kind: "annual", year: 2026 },
    }));
    h.mockTxProfileFindFirst.mockResolvedValue({ id: "member-1", status: "active" });
    h.mockMayChangeLifecycle.mockResolvedValue(true);
    h.mockGetGivebutterSecrets.mockResolvedValue({ apiKey: "gb-key", webhookSecret: "gb-secret" });

    // Default: a manual payment with no Givebutter linkage, fully refundable.
    h.state.preflightCalls = [];
    h.state.preflightRows = [{ givebutterTransactionId: null }];
    h.state.refundableOptions = [refundableOption()];
    h.state.scope = { eventId: undefined };
    h.state.eventPaymentStatus = "unpaid";
    setPaymentStatus("unpaid");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("Givebutter verification gate", () => {
    it("records the refund when Givebutter shows a refunded line, stamping Givebutter's refunded_at", async () => {
      h.state.preflightRows = [{ givebutterTransactionId: "gb-txn-1" }];
      h.mockGetTransaction.mockResolvedValue(
        givebutterTransaction([{ refunded: true, refunded_at: GIVEBUTTER_REFUNDED_AT }]),
      );

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(true);
      expect(h.mockGetTransaction).toHaveBeenCalledWith("gb-txn-1");
      // Givebutter is the ledger of record, so its timestamp wins over the local clock.
      expect(insertedPaymentValues()?.paymentDate).toBe(GIVEBUTTER_REFUNDED_AT);
    });

    it("falls back to the local clock when the refunded line carries no refunded_at", async () => {
      h.state.preflightRows = [{ givebutterTransactionId: "gb-txn-1" }];
      h.mockGetTransaction.mockResolvedValue(givebutterTransaction([{ refunded: true, refunded_at: null }]));

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(true);
      expect(insertedPaymentValues()?.paymentDate).toBe(NOW.toISOString());
    });

    it("blocks the refund when Givebutter returns line items and none of them is refunded", async () => {
      h.state.preflightRows = [{ givebutterTransactionId: "gb-txn-1" }];
      h.mockGetTransaction.mockResolvedValue(givebutterTransaction([{ refunded: false }]));

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe(
          "Givebutter does not show a refund for this payment. Issue the refund in Givebutter first — it will sync back automatically.",
        );
      }
      // Nothing may be written: the point of the gate is that the local row never leads Givebutter.
      expect(h.mockTransaction).not.toHaveBeenCalled();
      expect(h.mockInsert).not.toHaveBeenCalled();
    });

    it("blocks the refund when the Givebutter response carries no line items at all", async () => {
      h.state.preflightRows = [{ givebutterTransactionId: "gb-txn-1" }];
      h.mockGetTransaction.mockResolvedValue(givebutterTransaction(undefined));

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe(
          "Could not confirm this refund in Givebutter yet. Try again shortly, or issue the refund in Givebutter first.",
        );
      }
      expect(h.mockInsert).not.toHaveBeenCalled();
    });

    it("blocks the refund when the org has no active Givebutter connection", async () => {
      h.state.preflightRows = [{ givebutterTransactionId: "gb-txn-1" }];
      h.mockGetGivebutterSecrets.mockResolvedValue(null);

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe(
          "Givebutter is not connected, so this payment cannot be refunded from the portal. Issue the refund in Givebutter first.",
        );
      }
      expect(h.mockGivebutterClient).not.toHaveBeenCalled();
      expect(h.mockInsert).not.toHaveBeenCalled();
    });

    it("blocks the refund when the Givebutter API call fails rather than trusting the operator", async () => {
      h.state.preflightRows = [{ givebutterTransactionId: "gb-txn-1" }];
      h.mockGetTransaction.mockRejectedValue(new Error("Givebutter API unavailable"));

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("Givebutter API unavailable");
      }
      expect(h.mockInsert).not.toHaveBeenCalled();
    });

    it("skips verification entirely for a manual payment with no Givebutter transaction id", async () => {
      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(true);
      expect(h.mockGetGivebutterSecrets).not.toHaveBeenCalled();
      expect(h.mockGivebutterClient).not.toHaveBeenCalled();
      expect(insertedPaymentValues()?.paymentDate).toBe(NOW.toISOString());
      expect(h.mockLogInfo).toHaveBeenCalledWith(
        "Recording refund for a payment with no Givebutter transaction id",
        expect.objectContaining({ action: "recordRefund" }),
      );
    });
  });

  describe("pre-flight scoping", () => {
    it("rejects a payment owned by the org but not by this member without calling Givebutter", async () => {
      // The pre-flight join is scoped to the member's dues, so an org-owned payment belonging to
      // someone else resolves to no row — and must not spend a Givebutter round-trip.
      h.state.preflightRows = [];
      h.state.refundableOptions = [refundableOption({ paymentId: "pay-belonging-to-someone-else" })];

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(false);
      if (!result.success) {
        // The accurate message, not "issue the refund in Givebutter first".
        expect(result.error).toBe("Selected payment is not refundable for this member");
      }
      expect(h.mockGetGivebutterSecrets).not.toHaveBeenCalled();
      expect(h.mockGivebutterClient).not.toHaveBeenCalled();
      expect(h.mockLogInfo).not.toHaveBeenCalled();
    });

    it("runs the pre-flight lookup before any Givebutter call", async () => {
      h.state.preflightRows = [{ givebutterTransactionId: "gb-txn-1" }];
      h.mockGetTransaction.mockResolvedValue(
        givebutterTransaction([{ refunded: true, refunded_at: GIVEBUTTER_REFUNDED_AT }]),
      );

      await recordRefund("token-a", refundFormData());

      expect(h.mockPreflightSelect).toHaveBeenCalledTimes(1);
      expect(h.mockPreflightSelect.mock.invocationCallOrder[0]).toBeLessThan(
        h.mockGetGivebutterSecrets.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
      );
    });

    it("joins dues_payments so the lookup is filtered by member and year, not org alone", async () => {
      // Guards the regression directly: an org-only lookup would let a payment belonging to a
      // different member reach the Givebutter call, so assert the query shape, not just its rows.
      await recordRefund("token-a", refundFormData());

      expect(preflightCall("from")?.args[0]).toBe(payments);

      const join = preflightCall("innerJoin");
      expect(join?.args[0]).toBe(duesPayments);
      expect(boundValues(join?.args[1])).toEqual(expect.arrayContaining(["member-1", 2026, "org-1"]));

      expect(boundValues(preflightCall("where")?.args[0])).toEqual(expect.arrayContaining(["pay-1", "org-1"]));
      expect(preflightCall("limit")?.args[0]).toBe(1);
    });
  });

  describe("ledger validation", () => {
    it("rejects a refund larger than the remaining refundable balance", async () => {
      h.state.refundableOptions = [refundableOption({ remainingRefundable: 10 })];

      const result = await recordRefund("token-a", refundFormData({ amount: "25" }));

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("Refund amount exceeds the remaining refundable balance of $10.00");
      }
      expect(h.mockInsert).not.toHaveBeenCalled();
    });

    it("rejects a member that does not belong to the caller's org", async () => {
      h.mockTxProfileFindFirst.mockResolvedValue(undefined);

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("Member not found in this organization");
      }
      expect(h.mockInsert).not.toHaveBeenCalled();
    });

    it("re-authorizes the scope token the page rendered", async () => {
      await recordRefund("token-b", refundFormData());

      expect(h.mockRequireReconciliationScope).toHaveBeenCalledWith("token-b");
    });

    it("rejects a non-positive amount before touching the database", async () => {
      const result = await recordRefund("token-a", refundFormData({ amount: "0" }));

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toMatch(/greater than zero/i);
      }
      expect(h.mockPreflightSelect).not.toHaveBeenCalled();
      expect(h.mockTransaction).not.toHaveBeenCalled();
    });

    it("rejects a blank reason", async () => {
      const result = await recordRefund("token-a", refundFormData({ reason: "   " }));

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toMatch(/reason is required/i);
      }
      expect(h.mockTransaction).not.toHaveBeenCalled();
    });

    it("rejects an absent reason field", async () => {
      const result = await recordRefund("token-a", refundFormData({ reason: null }));

      expect(result.success).toBe(false);
      expect(h.mockTransaction).not.toHaveBeenCalled();
    });

    it("denies a caller the scope gate refuses before any other work", async () => {
      h.mockRequireReconciliationScope.mockRejectedValue(new Error("Finance role required"));

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("Finance role required");
      }
      expect(h.mockPreflightSelect).not.toHaveBeenCalled();
      expect(h.mockTransaction).not.toHaveBeenCalled();
    });
  });

  describe("ledger writes", () => {
    it("writes a negative payment and a matching dues line scoped to the org and rendered year", async () => {
      const result = await recordRefund("token-a", refundFormData({ amount: "25" }));

      expect(result.success).toBe(true);
      expect(insertedPaymentValues()).toMatchObject({
        userId: "member-1",
        amount: "-25",
        paymentMethod: "refund",
        paymentStatus: "succeeded",
        orgId: "org-1",
        rawWebhookData: {
          manual: true,
          refund: true,
          member_id: "member-1",
          original_payment_id: "pay-1",
          original_payment_amount: "100.00",
          reason: "Duplicate charge",
          notes: "refunded at the gate",
        },
      });
      expect(insertedDuesValues()).toMatchObject({
        paymentId: "refund-payment-1",
        userId: "member-1",
        // notes are trimmed and appended to the reason
        description: "Duplicate charge: refunded at the gate",
        itemType: "refund",
        price: "-25",
        total: "-25",
        year: 2026,
        eventId: null,
        orgId: "org-1",
      });
    });

    // playa-0i3qp.29: an event year's dues live on the event ledger, so the refund line must join it.
    it("writes the refund line to the rendered event's ledger, archived included", async () => {
      h.state.scope = { eventId: "event-1" };

      const result = await recordRefund("token-a", refundFormData({ amount: "25" }));

      expect(result.success).toBe(true);
      expect(insertedDuesValues()).toMatchObject({ eventId: "event-1", year: null, price: "-25" });
      // The pre-flight join is keyed on the event, not the year.
      const join = preflightCall("innerJoin");
      expect(boundValues(join?.args[1])).toEqual(expect.arrayContaining(["member-1", "event-1", "org-1"]));
      expect(boundValues(join?.args[1])).not.toContain(2026);
    });

    it("uses the bare reason as the dues description when no notes are supplied", async () => {
      const result = await recordRefund("token-a", refundFormData({ notes: null }));

      expect(result.success).toBe(true);
      expect(insertedDuesValues()?.description).toBe("Duplicate charge");
    });

    it("invalidates the payments and profiles caches and tracks the refund", async () => {
      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(true);
      expect(h.mockInvalidatePayments).toHaveBeenCalledTimes(1);
      expect(h.mockInvalidateProfiles).toHaveBeenCalledTimes(1);
      expect(h.mockTrack).toHaveBeenCalledWith("member-1", "refund_recorded", {
        amount: 25,
        reason: "Duplicate charge",
        revertStatus: true,
      });
    });
  });

  describe("member status revert", () => {
    it("reverts an active member to approved when the refund leaves them unpaid", async () => {
      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(true);
      expect(h.mockUpdateSet).toHaveBeenCalledWith({ status: "approved" });
    });

    it("asks whether the refund's ledger drives the org-wide status before demoting", async () => {
      await recordRefund("token-a", refundFormData());

      expect(h.mockMayChangeLifecycle).toHaveBeenCalledWith(
        expect.anything(),
        "org-1",
        { year: 2026 },
        {
          action: "recordRefund",
          memberId: "member-1",
          to: "approved",
        },
      );
    });

    // playa-0i3qp.11.3.16: profiles.status is org-wide, so refunding a past or archived event's
    // payment must not demote a member who is paid for the current event.
    it("records a refund on a non-current ledger without demoting the member", async () => {
      h.state.scope = { eventId: "event-1" };
      h.state.eventPaymentStatus = "partial";
      h.mockMayChangeLifecycle.mockResolvedValue(false);

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(true);
      expect(h.mockMayChangeLifecycle).toHaveBeenCalledWith(
        expect.anything(),
        "org-1",
        { year: 2026, eventId: "event-1" },
        { action: "recordRefund", memberId: "member-1", to: "approved" },
      );
      expect(h.mockUpdate).not.toHaveBeenCalled();
    });

    it("leaves the member active when the refund still leaves them paid", async () => {
      setPaymentStatus("paid");

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(true);
      expect(h.mockUpdate).not.toHaveBeenCalled();
    });

    // playa-0i3qp.29: the annual ledger excludes event rows, so reading it after an event refund
    // would see owed 0 / paid 0 and demote a member whose event balance is still paid.
    it("does not demote an event-year member whose event balance is still paid", async () => {
      h.state.scope = { eventId: "event-1" };
      h.state.eventPaymentStatus = "paid";
      setPaymentStatus("unpaid");

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(true);
      expect(h.mockIsDuesPaid).toHaveBeenCalledWith(expect.anything(), "org-1", "member-1", {
        year: 2026,
        eventId: "event-1",
      });
      expect(h.mockUpdate).not.toHaveBeenCalled();
    });

    it("demotes an event-year member once the refund leaves the event balance unpaid", async () => {
      h.state.scope = { eventId: "event-1" };
      h.state.eventPaymentStatus = "partial";
      setPaymentStatus("paid");

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(true);
      expect(h.mockUpdateSet).toHaveBeenCalledWith({ status: "approved" });
    });

    it("leaves the member active when the admin opts out via revert_status", async () => {
      const result = await recordRefund("token-a", refundFormData({ revert_status: "false" }));

      expect(result.success).toBe(true);
      expect(h.mockUpdate).not.toHaveBeenCalled();
      expect(h.mockTrack).toHaveBeenCalledWith(
        "member-1",
        "refund_recorded",
        expect.objectContaining({
          revertStatus: false,
        }),
      );
    });

    it("defaults revert_status to true when the field is absent", async () => {
      const formData = refundFormData();
      expect(formData.get("revert_status")).toBeNull();

      const result = await recordRefund("token-a", formData);

      expect(result.success).toBe(true);
      expect(h.mockUpdateSet).toHaveBeenCalledWith({ status: "approved" });
    });

    it("does not revert a member who is not active", async () => {
      h.mockTxProfileFindFirst.mockResolvedValue({ id: "member-1", status: "approved" });

      const result = await recordRefund("token-a", refundFormData());

      expect(result.success).toBe(true);
      expect(h.mockUpdate).not.toHaveBeenCalled();
    });
  });
});
