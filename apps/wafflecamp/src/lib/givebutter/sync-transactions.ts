import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";
import {
  GIVEBUTTER_WEBHOOK_EVENTS,
  type GivebutterPayload,
  givebutterPaymentSchema,
  processGivebutterPayment,
} from "@/lib/webhooks/givebutter";
import type { Json, TablesInsert } from "@/types/database";

import { GivebutterClient } from "./client";
import type { GbTransaction } from "./schemas";

const RECONCILIATION_LOOKBACK_DAYS = 7;
const SUCCEEDED_STATUS = "succeeded";
const PENDING_STATUS = "pending";
const REFUNDED_STATUS = "refunded";
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const REFUND_QUEUE = "gb_refund_apply";
const REFUND_ENQUEUED_REASON = "refund_enqueued";

interface SyncTransactionReconciliationResult {
  scanned: number;
  refundsEnqueued: number;
  missingPayments: number;
  promoted: number;
  /** Local rows marked refunded that Givebutter shows as not refunded (WAFW-435). */
  refundMismatches: number;
}

/**
 * Wrap a settled API transaction as a `transaction.succeeded` webhook payload so
 * it can be replayed through the shared payment processor. Givebutter sends no
 * webhook when a delayed transaction (ACH) settles, so reconciliation synthesizes
 * the missing event from the now-succeeded transaction record.
 */
const buildSettlePayload = (tx: GbTransaction): GivebutterPayload =>
  givebutterPaymentSchema.parse({
    // Top-level `id` mirrors the real webhook envelope so getGivebutterActivityId
    // can dedupe the webhook_logs row — otherwise each reconciliation attempt for
    // the same transaction inserts a fresh log row. Keyed on the transaction id so
    // repeated promotion attempts reuse the same activity row.
    id: tx.id,
    event: GIVEBUTTER_WEBHOOK_EVENTS.transactionSucceeded,
    data: tx,
  });

interface RefundMessage {
  transaction_id: string;
  refunded_at: string | null;
  amount: number;
}

type PaymentLookupRow = {
  id: string;
  payment_status: string | null;
  givebutter_transaction_id: string;
};

const getUpdatedSince = (): string => new Date(Date.now() - RECONCILIATION_LOOKBACK_DAYS * ONE_DAY_MS).toISOString();

const getRefundMessage = (tx: GbTransaction): RefundMessage | null => {
  const refundedLine = tx.transactions?.find((line) => line.refunded === true);
  if (!refundedLine) return null;

  return {
    transaction_id: tx.id,
    refunded_at: refundedLine.refunded_at ?? null,
    amount: refundedLine.amount,
  };
};

const groupPaymentsByTransactionId = (payments: PaymentLookupRow[]): Map<string, PaymentLookupRow[]> => {
  const byTransactionId = new Map<string, PaymentLookupRow[]>();

  for (const payment of payments) {
    const existing = byTransactionId.get(payment.givebutter_transaction_id) ?? [];
    existing.push(payment);
    byTransactionId.set(payment.givebutter_transaction_id, existing);
  }

  return byTransactionId;
};

export async function syncTransactionReconciliation(): Promise<SyncTransactionReconciliationResult> {
  const client = new GivebutterClient();
  const admin = createServiceClient();
  const updatedSince = getUpdatedSince();

  let scanned = 0;
  let refundsEnqueued = 0;
  let missingPayments = 0;
  let promoted = 0;
  let refundMismatches = 0;

  for (let page = 1; ; page++) {
    const { data, meta } = await client.listTransactions({ page, updatedSince });
    scanned += data.length;

    const transactionIds = data.map((tx) => tx.id);
    let paymentsByTransactionId = new Map<string, PaymentLookupRow[]>();

    if (transactionIds.length > 0) {
      const { data: payments, error: paymentsError } = await admin
        .from("payments")
        .select("id, payment_status, givebutter_transaction_id")
        .in("givebutter_transaction_id", transactionIds)
        .returns<PaymentLookupRow[]>();

      if (paymentsError) {
        logError(paymentsError, {
          action: "syncTransactionReconciliation",
          extra: { page, stage: "payment_lookup" },
        });
        if (meta.current_page >= meta.last_page) break;
        continue;
      }

      paymentsByTransactionId = groupPaymentsByTransactionId(payments ?? []);
    }

    for (const tx of data) {
      const payments = paymentsByTransactionId.get(tx.id) ?? [];

      if (payments.length === 0) {
        missingPayments++;

        const { data: existingSkipped, error: existingSkippedError } = await admin
          .from("transaction_reconciliation_skipped")
          .select("alert_sent, reason")
          .eq("transaction_id", tx.id)
          .maybeSingle();

        if (existingSkippedError) {
          logError(existingSkippedError, {
            action: "syncTransactionReconciliation",
            extra: { transaction_id: tx.id, stage: "missing_payment_lookup" },
          });
          continue;
        }

        if (existingSkipped?.reason === REFUND_ENQUEUED_REASON) {
          continue;
        }

        const alreadyAlerted = existingSkipped?.alert_sent === true;

        const skippedRow: TablesInsert<"transaction_reconciliation_skipped"> = {
          transaction_id: tx.id,
          reason: "no_local_payment_row",
          last_seen_at: new Date().toISOString(),
          alert_sent: true,
        };
        const { error: upsertError } = await admin
          .from("transaction_reconciliation_skipped")
          .upsert(skippedRow, { onConflict: "transaction_id" });

        if (upsertError) {
          logError(upsertError, {
            action: "syncTransactionReconciliation",
            extra: { transaction_id: tx.id, stage: "missing_payment_upsert" },
          });
          continue;
        }

        if (!alreadyAlerted) {
          logWarning("Givebutter transaction has no local payment row", {
            action: "syncTransactionReconciliation",
            extra: { transaction_id: tx.id, tag: "gb.transaction.no_local_payment" },
          });
        }
        continue;
      }

      const refundMessage = getRefundMessage(tx);

      // Inverse of the refund path below: a local row marked refunded whose
      // Givebutter transaction shows no refund. That is a false refund — the
      // member reads as unpaid and starts getting dues nudges for money they
      // still owe us (WAFW-435). Surface it; a human decides whether the money
      // moved, because auto-correcting payment state from a single API read
      // would be the same optimism that caused the incident.
      // `transactions` is optional on the API response, and getRefundMessage()
      // cannot tell "this transaction has no refund" from "this response carried
      // no line items". Only the first is evidence of a mismatch; treating the
      // second as one would re-flag every locally refunded payment in the
      // 7-day window on every hourly run.
      if (Array.isArray(tx.transactions) && !refundMessage) {
        const falselyRefunded = payments.filter((p) => p.payment_status === REFUNDED_STATUS);

        for (const payment of falselyRefunded) {
          refundMismatches++;
          logError(
            new Error(
              `Payment ${payment.id} is marked refunded locally but Givebutter transaction ${tx.id} shows no refund`,
            ),
            {
              action: "syncTransactionReconciliation.refundMismatch",
              extra: {
                payment_id: payment.id,
                transaction_id: tx.id,
                givebutter_status: tx.status,
                tag: "gb.transaction.false_refund",
              },
            },
          );
        }
      }

      // Settle pending → succeeded. Givebutter emits no webhook when a delayed
      // transaction (ACH) clears, so a local row stays 'pending' forever. When the
      // API now reports the transaction succeeded, replay it through the payment
      // processor: this promotes the row, recomputes dues, activates the member,
      // and fires the deferred confirmation. Idempotent — once promoted the row is
      // no longer 'pending', so later runs skip it. Refunds fall through to the
      // existing refund path below.
      if (
        !refundMessage &&
        tx.status === SUCCEEDED_STATUS &&
        payments.some((p) => p.payment_status === PENDING_STATUS)
      ) {
        try {
          const payload = buildSettlePayload(tx);
          await processGivebutterPayment(payload, JSON.stringify(payload));
          promoted++;
        } catch (error) {
          logError(error, {
            action: "syncTransactionReconciliation",
            extra: { transaction_id: tx.id, stage: "promote_pending" },
          });
        }
        continue;
      }

      if (!refundMessage || !payments.some((payment) => payment.payment_status === "succeeded")) {
        continue;
      }

      const { data: existingRefundEnqueue, error: existingRefundEnqueueError } = await admin
        .from("transaction_reconciliation_skipped")
        .select("transaction_id")
        .eq("transaction_id", tx.id)
        .eq("reason", REFUND_ENQUEUED_REASON)
        .maybeSingle();

      if (existingRefundEnqueueError) {
        logError(existingRefundEnqueueError, {
          action: "syncTransactionReconciliation",
          extra: { transaction_id: tx.id, stage: "refund_enqueue_lookup" },
        });
        continue;
      }

      if (existingRefundEnqueue) continue;

      const { error: sendError } = await admin.rpc("givebutter_queue_send", {
        target_queue: REFUND_QUEUE,
        payload: refundMessage as unknown as Json,
      });

      if (sendError) {
        logError(sendError, {
          action: "syncTransactionReconciliation",
          extra: { transaction_id: tx.id, stage: "refund_enqueue" },
        });
        continue;
      }

      const { error: trackError } = await admin.from("transaction_reconciliation_skipped").upsert(
        {
          transaction_id: tx.id,
          reason: REFUND_ENQUEUED_REASON,
          last_seen_at: new Date().toISOString(),
          alert_sent: true,
        },
        { onConflict: "transaction_id" },
      );

      if (trackError) {
        logError(trackError, {
          action: "syncTransactionReconciliation",
          extra: { transaction_id: tx.id, stage: "refund_enqueue_track" },
        });
      }

      refundsEnqueued++;
    }

    if (meta.current_page >= meta.last_page) break;
  }

  logInfo("syncTransactionReconciliation complete", {
    action: "syncTransactionReconciliation",
    extra: { scanned, refundsEnqueued, missingPayments, promoted, refundMismatches },
  });

  return { scanned, refundsEnqueued, missingPayments, promoted, refundMismatches };
}
