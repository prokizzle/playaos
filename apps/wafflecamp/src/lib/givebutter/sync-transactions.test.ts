import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";
import { processGivebutterPayment } from "@/lib/webhooks/givebutter";

import { GivebutterClient } from "./client";
import type { GbTransaction } from "./schemas";
import { syncTransactionReconciliation } from "./sync-transactions";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(),
}));

vi.mock("./client", () => ({
  GivebutterClient: vi.fn(),
}));

// Mock only the payment processor — keep the real schema + event constants so
// buildSettlePayload still validates the synthesized payload.
vi.mock("@/lib/webhooks/givebutter", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, processGivebutterPayment: vi.fn(() => Promise.resolve({ success: true })) };
});

type QueryResult<T> = {
  data: T;
  error: Error | null;
};

interface QueryChain<T> extends Promise<QueryResult<T>> {
  select: ReturnType<typeof vi.fn>;
  eq: ReturnType<typeof vi.fn>;
  in: ReturnType<typeof vi.fn>;
  returns: ReturnType<typeof vi.fn>;
  maybeSingle: ReturnType<typeof vi.fn>;
}

type TransactionsResponse = Awaited<ReturnType<GivebutterClient["listTransactions"]>>;

const makeTransaction = (overrides: Partial<GbTransaction> = {}): GbTransaction => ({
  id: "tx-1",
  status: "succeeded",
  amount: 100,
  email: "member@example.com",
  first_name: "Member",
  last_name: "One",
  payment_method: "card",
  created_at: "2026-06-03T00:00:00.000Z",
  updated_at: "2026-06-04T00:00:00.000Z",
  transactions: [{ id: "inner-1", amount: 100, refunded: false, line_items: [] }],
  ...overrides,
});

const makeTransactionsResponse = (transactions: GbTransaction[]): TransactionsResponse => ({
  data: transactions,
  links: { first: null, last: null, prev: null, next: null },
  meta: { current_page: 1, last_page: 1, per_page: 20, total: transactions.length },
});

const makeQueryChain = <T>(result: QueryResult<T>): QueryChain<T> => {
  let chain: QueryChain<T>;
  chain = Object.assign(Promise.resolve(result), {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    returns: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
  });
  return chain;
};

const setupSupabase = (
  paymentBatchesByPage: Array<Array<{ id: string; payment_status: string | null; givebutter_transaction_id: string }>>,
  options: {
    upsertError?: Error;
    skippedRowsByQuery?: Array<{ alert_sent: boolean; reason?: string } | { transaction_id: string } | null>;
    skippedLookupError?: Error;
  } = {},
) => {
  const paymentBatches = [...paymentBatchesByPage];
  const skippedRows = [...(options.skippedRowsByQuery ?? [])];
  const upsert = vi.fn().mockResolvedValue({ error: options.upsertError ?? null });
  const send = vi.fn().mockResolvedValue({ error: null });
  const from = vi.fn((table: string) => {
    if (table === "payments") {
      return {
        select: vi.fn(() => makeQueryChain({ data: paymentBatches.shift() ?? [], error: null })),
      };
    }

    if (table === "transaction_reconciliation_skipped") {
      return {
        select: vi.fn(() =>
          makeQueryChain({
            data: skippedRows.shift() ?? null,
            error: options.skippedLookupError ?? null,
          }),
        ),
        upsert,
      };
    }

    return {};
  });
  const rpc = vi.fn((functionName: string, args: unknown) => {
    if (functionName === "givebutter_queue_send") return send(functionName, args);
    return Promise.resolve({ error: null });
  });

  vi.mocked(createServiceClient).mockReturnValue({ from, rpc } as unknown as ReturnType<typeof createServiceClient>);

  return { from, rpc, send, upsert };
};

describe("syncTransactionReconciliation", () => {
  const listTransactions = vi.fn<GivebutterClient["listTransactions"]>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-04T12:00:00.000Z"));
    vi.mocked(GivebutterClient).mockImplementation(function GivebutterClientMock() {
      return { listTransactions } as unknown as GivebutterClient;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("enqueues refunds and records missing local payments", async () => {
    listTransactions.mockResolvedValue(
      makeTransactionsResponse([
        makeTransaction({
          id: "tx-refunded",
          transactions: [
            {
              id: "inner-refunded",
              amount: 100,
              refunded: true,
              refunded_at: "2026-06-04T00:00:00.000Z",
              line_items: [],
            },
          ],
        }),
        makeTransaction({ id: "tx-missing" }),
      ]),
    );
    const { send, upsert } = setupSupabase(
      [[{ id: "pay-1", payment_status: "succeeded", givebutter_transaction_id: "tx-refunded" }]],
      {
        skippedRowsByQuery: [null, null],
      },
    );

    const result = await syncTransactionReconciliation();

    expect(listTransactions).toHaveBeenCalledWith({
      page: 1,
      updatedSince: "2026-05-28T12:00:00.000Z",
    });
    expect(send).toHaveBeenCalledWith("givebutter_queue_send", {
      target_queue: "gb_refund_apply",
      payload: {
        transaction_id: "tx-refunded",
        refunded_at: "2026-06-04T00:00:00.000Z",
        amount: 100,
      },
    });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        transaction_id: "tx-refunded",
        reason: "refund_enqueued",
        alert_sent: true,
      }),
      { onConflict: "transaction_id" },
    );
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        transaction_id: "tx-missing",
        reason: "no_local_payment_row",
        alert_sent: true,
      }),
      { onConflict: "transaction_id" },
    );
    expect(logWarning).toHaveBeenCalledWith(
      "Givebutter transaction has no local payment row",
      expect.objectContaining({
        extra: expect.objectContaining({ transaction_id: "tx-missing", tag: "gb.transaction.no_local_payment" }),
      }),
    );
    expect(result).toEqual({ scanned: 2, refundsEnqueued: 1, missingPayments: 1, promoted: 0, refundMismatches: 0 });
  });

  it("flags a local refund that Givebutter has no record of (WAFW-435)", async () => {
    // WAFW-435: Givebutter shows the transaction captured and not refunded,
    // but the local row was marked refunded by the portal button.
    listTransactions.mockResolvedValue(
      makeTransactionsResponse([
        makeTransaction({
          id: "tx-false-refund",
          transactions: [{ id: "inner", amount: 1500, refunded: false, line_items: [] }],
        }),
      ]),
    );
    const { send } = setupSupabase([
      [{ id: "pay-false", payment_status: "refunded", givebutter_transaction_id: "tx-false-refund" }],
    ]);

    const result = await syncTransactionReconciliation();

    expect(result).toEqual({ scanned: 1, refundsEnqueued: 0, missingPayments: 0, promoted: 0, refundMismatches: 1 });
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining("marked refunded locally") }),
      expect.objectContaining({
        action: "syncTransactionReconciliation.refundMismatch",
        extra: expect.objectContaining({ payment_id: "pay-false", tag: "gb.transaction.false_refund" }),
      }),
    );
    // Detection only — the payment state is never rewritten from one API read.
    expect(send).not.toHaveBeenCalled();
  });

  it("does not flag a mismatch when the API response carries no line items", async () => {
    // `transactions` is optional. Absent is "no evidence", not "no refund" — the
    // difference is a Sentry alert per refunded payment per hour.
    listTransactions.mockResolvedValue(
      makeTransactionsResponse([makeTransaction({ id: "tx-no-lines", transactions: undefined })]),
    );
    setupSupabase([[{ id: "pay-refunded", payment_status: "refunded", givebutter_transaction_id: "tx-no-lines" }]]);

    const result = await syncTransactionReconciliation();

    expect(result.refundMismatches).toBe(0);
    expect(logError).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: "syncTransactionReconciliation.refundMismatch" }),
    );
  });

  it("does not flag a succeeded local payment that Givebutter has not refunded", async () => {
    listTransactions.mockResolvedValue(
      makeTransactionsResponse([
        makeTransaction({
          id: "tx-normal",
          transactions: [{ id: "inner", amount: 100, refunded: false, line_items: [] }],
        }),
      ]),
    );
    setupSupabase([[{ id: "pay-ok", payment_status: "succeeded", givebutter_transaction_id: "tx-normal" }]]);

    const result = await syncTransactionReconciliation();

    expect(result.refundMismatches).toBe(0);
  });

  it("records missing local payments as alerted after logging the warning", async () => {
    listTransactions.mockResolvedValue(makeTransactionsResponse([makeTransaction({ id: "tx-missing" })]));
    const { upsert } = setupSupabase([[]]);

    const result = await syncTransactionReconciliation();

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        transaction_id: "tx-missing",
        alert_sent: true,
      }),
      { onConflict: "transaction_id" },
    );
    expect(logWarning).toHaveBeenCalled();
    expect(result).toEqual({ scanned: 1, refundsEnqueued: 0, missingPayments: 1, promoted: 0, refundMismatches: 0 });
  });

  it("skips refunded transactions for pending local payments", async () => {
    listTransactions.mockResolvedValue(
      makeTransactionsResponse([
        makeTransaction({
          id: "tx-pending",
          transactions: [{ id: "inner-refunded", amount: 100, refunded: true, line_items: [] }],
        }),
      ]),
    );
    const { send, upsert } = setupSupabase([
      [{ id: "pay-1", payment_status: "pending", givebutter_transaction_id: "tx-pending" }],
    ]);

    const result = await syncTransactionReconciliation();

    expect(result).toEqual({ scanned: 1, refundsEnqueued: 0, missingPayments: 0, promoted: 0, refundMismatches: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("does not re-log missing payments after alert_sent is set", async () => {
    listTransactions.mockResolvedValue(makeTransactionsResponse([makeTransaction({ id: "tx-missing" })]));
    const { upsert } = setupSupabase([[]], { skippedRowsByQuery: [{ alert_sent: true }] });

    const result = await syncTransactionReconciliation();

    expect(result).toEqual({ scanned: 1, refundsEnqueued: 0, missingPayments: 1, promoted: 0, refundMismatches: 0 });
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ transaction_id: "tx-missing", alert_sent: true }), {
      onConflict: "transaction_id",
    });
    expect(logWarning).not.toHaveBeenCalled();
  });

  it("skips refund enqueue when all local payments are terminal", async () => {
    listTransactions.mockResolvedValue(
      makeTransactionsResponse([
        makeTransaction({
          id: "tx-terminal",
          transactions: [{ id: "inner-refunded", amount: 100, refunded: true, line_items: [] }],
        }),
      ]),
    );
    const { send, upsert } = setupSupabase([
      [{ id: "pay-1", payment_status: "refunded", givebutter_transaction_id: "tx-terminal" }],
    ]);

    const result = await syncTransactionReconciliation();

    expect(send).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
    expect(result).toEqual({ scanned: 1, refundsEnqueued: 0, missingPayments: 0, promoted: 0, refundMismatches: 0 });
  });

  it("counts missing local payments when recording the skipped row fails", async () => {
    listTransactions.mockResolvedValue(makeTransactionsResponse([makeTransaction({ id: "tx-missing" })]));
    const upsertError = new Error("upsert failed");
    setupSupabase([[]], { upsertError, skippedRowsByQuery: [null] });

    const result = await syncTransactionReconciliation();

    expect(result).toEqual({ scanned: 1, refundsEnqueued: 0, missingPayments: 1, promoted: 0, refundMismatches: 0 });
    expect(logError).toHaveBeenCalledWith(upsertError, {
      action: "syncTransactionReconciliation",
      extra: { transaction_id: "tx-missing", stage: "missing_payment_upsert" },
    });
    expect(logWarning).not.toHaveBeenCalled();
  });

  it("does not re-enqueue refunds already tracked in reconciliation_skipped", async () => {
    listTransactions.mockResolvedValue(
      makeTransactionsResponse([
        makeTransaction({
          id: "tx-refunded",
          transactions: [{ id: "inner-refunded", amount: 100, refunded: true, line_items: [] }],
        }),
      ]),
    );
    const { send, upsert } = setupSupabase(
      [[{ id: "pay-1", payment_status: "succeeded", givebutter_transaction_id: "tx-refunded" }]],
      { skippedRowsByQuery: [{ transaction_id: "tx-refunded" }] },
    );

    const result = await syncTransactionReconciliation();

    expect(result).toEqual({ scanned: 1, refundsEnqueued: 0, missingPayments: 0, promoted: 0, refundMismatches: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("does not overwrite refund_enqueued sentinel when the local payment row is missing", async () => {
    listTransactions.mockResolvedValue(makeTransactionsResponse([makeTransaction({ id: "tx-refunded" })]));
    const { upsert } = setupSupabase([[]], {
      skippedRowsByQuery: [{ alert_sent: true, reason: "refund_enqueued" }],
    });

    const result = await syncTransactionReconciliation();

    expect(result).toEqual({ scanned: 1, refundsEnqueued: 0, missingPayments: 1, promoted: 0, refundMismatches: 0 });
    expect(upsert).not.toHaveBeenCalled();
    expect(logWarning).not.toHaveBeenCalled();
  });

  it("logs completion metrics", async () => {
    listTransactions.mockResolvedValue(makeTransactionsResponse([]));
    setupSupabase([]);

    await syncTransactionReconciliation();

    expect(logInfo).toHaveBeenCalledWith("syncTransactionReconciliation complete", {
      action: "syncTransactionReconciliation",
      extra: { scanned: 0, refundsEnqueued: 0, missingPayments: 0, promoted: 0, refundMismatches: 0 },
    });
  });

  it("promotes a settled transaction whose local payment is still pending", async () => {
    listTransactions.mockResolvedValue(
      makeTransactionsResponse([
        makeTransaction({
          id: "tx-ach",
          status: "succeeded",
          payment_method: "ach",
          transactions: [{ id: "inner-ach", amount: 100, refunded: false, line_items: [] }],
        }),
      ]),
    );
    const { send, upsert } = setupSupabase([
      [{ id: "pay-ach", payment_status: "pending", givebutter_transaction_id: "tx-ach" }],
    ]);

    const result = await syncTransactionReconciliation();

    expect(processGivebutterPayment).toHaveBeenCalledTimes(1);
    const [payloadArg, rawArg] = vi.mocked(processGivebutterPayment).mock.calls[0];
    expect(payloadArg).toMatchObject({
      id: "tx-ach",
      event: "transaction.succeeded",
      data: { id: "tx-ach", status: "succeeded" },
    });
    expect(rawArg).toBe(JSON.stringify(payloadArg));
    // Promotion replaces the refund/missing paths — neither fires for this tx.
    expect(send).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
    expect(result).toEqual({ scanned: 1, refundsEnqueued: 0, missingPayments: 0, promoted: 1, refundMismatches: 0 });
  });

  it("does not promote when the local payment is already succeeded", async () => {
    listTransactions.mockResolvedValue(makeTransactionsResponse([makeTransaction({ id: "tx-done" })]));
    setupSupabase([[{ id: "pay-done", payment_status: "succeeded", givebutter_transaction_id: "tx-done" }]]);

    const result = await syncTransactionReconciliation();

    expect(processGivebutterPayment).not.toHaveBeenCalled();
    expect(result).toEqual({ scanned: 1, refundsEnqueued: 0, missingPayments: 0, promoted: 0, refundMismatches: 0 });
  });

  it("counts the promotion but does not throw when the processor fails", async () => {
    vi.mocked(processGivebutterPayment).mockRejectedValueOnce(new Error("processor boom"));
    listTransactions.mockResolvedValue(
      makeTransactionsResponse([makeTransaction({ id: "tx-ach", payment_method: "ach" })]),
    );
    setupSupabase([[{ id: "pay-ach", payment_status: "pending", givebutter_transaction_id: "tx-ach" }]]);

    const result = await syncTransactionReconciliation();

    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: expect.objectContaining({ transaction_id: "tx-ach", stage: "promote_pending" }),
      }),
    );
    // Processor threw, so the row was not promoted — counter stays 0.
    expect(result).toEqual({ scanned: 1, refundsEnqueued: 0, missingPayments: 0, promoted: 0, refundMismatches: 0 });
  });
});
