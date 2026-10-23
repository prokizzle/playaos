// Edge Function: givebutter-queue-consumer
// Idle/safe-mode consumer for Givebutter pgmq queues.
//
// Production producers may enqueue work before the full dispatch consumer is
// deployed. Drain only explicit smoke-test messages; preserve or archive real
// work so it can be redriven after dispatch lands.

import { legacyWriteFreezeResponse } from "../_shared/legacy-write-freeze.ts";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const VT_SECONDS = 300;
const BATCH_SIZE = 10;
const ORPHAN_CLEANUP_BATCH_SIZE = 3;
const MAX_IDLE_READ_COUNT = 8;
const GIVEBUTTER_BASE_URL = "https://api.givebutter.com/v1";
const GIVEBUTTER_REQUEST_TIMEOUT_MS = 15_000;
const ZERO_UUID = "00000000-0000-0000-0000-000000000000";
const POSTGRES_BIGINT_MIN = -(2n ** 63n);
const POSTGRES_BIGINT_MAX = 2n ** 63n - 1n;

const QUEUES = ["gb_webhook_replay", "gb_refund_apply", "gb_orphan_code_cleanup"] as const;

type QueueName = (typeof QUEUES)[number];
type QueueDisposition =
  | "processed"
  | "smoke_deleted"
  | "smoke_delete_failed"
  | "preserved"
  | "transient_retained"
  | "archived"
  | "archive_failed";
type QueueSummary = Record<QueueName, QueueStats>;

interface QueueStats {
  read: number;
  processed: number;
  smokeDeleted: number;
  smokeDeleteFailed: number;
  preserved: number;
  transientRetained: number;
  archived: number;
  archiveFailed: number;
}

interface QueueMessage {
  msg_id: string;
  read_ct: number;
  message: unknown;
}

interface WebhookReplayMessage {
  webhook_log_id: string;
}

interface RefundApplyMessage {
  transaction_id: string;
  refunded_at?: string | null;
  amount?: number;
}

interface OrphanCodeCleanupMessage {
  gb_code_id: number;
  attempted_at?: string;
}

interface GivebutterDeleteResult {
  ok: boolean;
  transient: boolean;
  status: number;
  message: string;
}

interface GivebutterMutationResult {
  ok: boolean;
  transient: boolean;
  status: number;
  message: string;
}

interface PaymentRow {
  id: string;
  payment_status: string | null;
  user_id: string | null;
}

interface ScholarshipRow {
  givebutter_discount_code_id: number | null;
  givebutter_active: boolean | null;
  id: string;
  used_at: string | null;
}

const jsonResponse = (body: Record<string, unknown>, init: ResponseInit = {}): Response =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  });

const parseQueueId = (value: unknown): string | null => {
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    const parsed = BigInt(value);
    return parsed >= POSTGRES_BIGINT_MIN && parsed <= POSTGRES_BIGINT_MAX ? value : null;
  }
  if (typeof value === "bigint") {
    return value >= POSTGRES_BIGINT_MIN && value <= POSTGRES_BIGINT_MAX ? value.toString() : null;
  }
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return String(value);
  }
  return null;
};

const parseQueueInteger = (value: unknown): number | null => {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isSafeInteger(parsed) ? parsed : null;
};

const parseQueueMessages = (value: unknown, queue: QueueName): QueueMessage[] => {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item) => {
    if (!item || typeof item !== "object") {
      console.warn(`[givebutter-queue-consumer] Dropping invalid ${queue} item`);
      return [];
    }

    const record = item as Record<string, unknown>;
    const msgId = parseQueueId(record.msg_id);
    const readCt = parseQueueInteger(record.read_ct);
    if (msgId === null || readCt === null) {
      console.warn(
        `[givebutter-queue-consumer] Dropping ${queue} item with invalid msg_id/read_ct types msg_id=${typeof record.msg_id} read_ct=${typeof record.read_ct}`,
      );
      return [];
    }

    return [{ msg_id: msgId, read_ct: readCt, message: record.message }];
  });
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isSmokeTestMessage = (queue: QueueName, value: unknown): boolean => {
  if (!isRecord(value)) return false;

  if (value.type === "smoke_test" || value.smoke_test === true) return true;

  return queue === "gb_webhook_replay" && value.webhook_log_id === ZERO_UUID;
};

const parseWebhookReplayMessage = (value: unknown): WebhookReplayMessage | null => {
  if (!isRecord(value) || typeof value.webhook_log_id !== "string") return null;
  return value.webhook_log_id.length > 0 ? { webhook_log_id: value.webhook_log_id } : null;
};

const parseRefundApplyMessage = (value: unknown): RefundApplyMessage | null => {
  if (!isRecord(value) || typeof value.transaction_id !== "string" || value.transaction_id.length === 0) {
    return null;
  }
  if (value.refunded_at !== undefined && value.refunded_at !== null && typeof value.refunded_at !== "string") {
    return null;
  }
  if (value.amount !== undefined && (typeof value.amount !== "number" || !Number.isFinite(value.amount))) {
    return null;
  }

  return {
    transaction_id: value.transaction_id,
    refunded_at: value.refunded_at as string | null | undefined,
    amount: value.amount,
  };
};

const parseOrphanCodeCleanupMessage = (value: unknown): OrphanCodeCleanupMessage | null => {
  if (
    !isRecord(value) ||
    typeof value.gb_code_id !== "number" ||
    !Number.isSafeInteger(value.gb_code_id) ||
    value.gb_code_id <= 0
  ) {
    return null;
  }
  if (value.attempted_at !== undefined && typeof value.attempted_at !== "string") return null;

  return {
    gb_code_id: value.gb_code_id,
    attempted_at: value.attempted_at,
  };
};

const isProductionMessage = (queue: QueueName, value: unknown): boolean => {
  switch (queue) {
    case "gb_webhook_replay":
      return parseWebhookReplayMessage(value) !== null;
    case "gb_refund_apply":
      return parseRefundApplyMessage(value) !== null;
    case "gb_orphan_code_cleanup":
      return parseOrphanCodeCleanupMessage(value) !== null;
  }
};

const getSupabase = (): SupabaseClient | null => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRole) {
    console.error("[givebutter-queue-consumer] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not configured");
    return null;
  }

  return createClient(supabaseUrl, serviceRole);
};

const getGivebutterToken = (): string | null => {
  if (Deno.env.get("GIVEBUTTER_API_READONLY") === "true") {
    console.warn("[givebutter-queue-consumer] GIVEBUTTER_API_READONLY=true; preserving mutating queue work");
    return null;
  }

  const token = Deno.env.get("GIVEBUTTER_API_TOKEN");
  if (!token) {
    console.error("[givebutter-queue-consumer] GIVEBUTTER_API_TOKEN is not configured");
    return null;
  }
  return token;
};

const deleteGivebutterDiscountCode = async (gbCodeId: number): Promise<GivebutterDeleteResult> => {
  const token = getGivebutterToken();
  if (!token) {
    return {
      ok: false,
      transient: true,
      status: -1,
      message: "Givebutter API token unavailable or readonly mode enabled",
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GIVEBUTTER_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${GIVEBUTTER_BASE_URL}/discount-codes/${gbCodeId}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });

    if (response.ok || response.status === 404) {
      await response.arrayBuffer().catch(() => undefined);
      return {
        ok: true,
        transient: false,
        status: response.status,
        message:
          response.status === 404 ? "Givebutter discount code already deleted" : "Givebutter discount code deleted",
      };
    }

    const transient = response.status === 429 || response.status >= 500;
    const message = await response.text().catch(() => "");
    return {
      ok: false,
      transient,
      status: response.status,
      message: message || `Givebutter DELETE failed with ${response.status}`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      transient: true,
      status: 0,
      message: `Givebutter DELETE network error: ${message}`,
    };
  } finally {
    clearTimeout(timeout);
  }
};

const readQueue = async (supabase: SupabaseClient, queue: QueueName): Promise<QueueMessage[]> => {
  const batchSize = queue === "gb_orphan_code_cleanup" ? ORPHAN_CLEANUP_BATCH_SIZE : BATCH_SIZE;
  const { data, error } = await supabase.rpc("givebutter_queue_read", {
    target_queue: queue,
    n: batchSize,
    vt_seconds: VT_SECONDS,
  });
  if (error) {
    console.error(`[givebutter-queue-consumer] givebutter_queue_read failed on ${queue}:`, error);
    return [];
  }
  return parseQueueMessages(data, queue);
};

const deleteQueueMessage = async (supabase: SupabaseClient, queue: QueueName, msgId: string): Promise<boolean> => {
  const { data, error } = await supabase.rpc("givebutter_queue_delete", {
    target_queue: queue,
    msg_id: msgId,
  });
  if (error) {
    console.error(`[givebutter-queue-consumer] givebutter_queue_delete failed on ${queue} msg ${msgId}:`, error);
    return false;
  }
  if (data === false) {
    console.error(`[givebutter-queue-consumer] givebutter_queue_delete returned false on ${queue} msg ${msgId}`);
    return false;
  }
  return true;
};

const archiveQueueMessage = async (supabase: SupabaseClient, queue: QueueName, msgId: string): Promise<boolean> => {
  const { data, error } = await supabase.rpc("givebutter_queue_archive", {
    target_queue: queue,
    msg_id: msgId,
  });
  if (error) {
    console.error(`[givebutter-queue-consumer] givebutter_queue_archive failed on ${queue} msg ${msgId}:`, error);
    return false;
  }
  if (data === false) {
    console.error(`[givebutter-queue-consumer] givebutter_queue_archive returned false on ${queue} msg ${msgId}`);
    return false;
  }
  return true;
};

const updateGivebutterDiscountCodeActive = async (
  discountCodeId: number,
  active: boolean,
): Promise<GivebutterMutationResult> => {
  const token = getGivebutterToken();
  if (!token) {
    return {
      ok: false,
      transient: true,
      status: -1,
      message: "Givebutter API token unavailable or readonly mode enabled",
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GIVEBUTTER_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${GIVEBUTTER_BASE_URL}/discount-codes/${discountCodeId}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ active }),
      signal: controller.signal,
    });

    if (response.ok) {
      await response.arrayBuffer().catch(() => undefined);
      return {
        ok: true,
        transient: false,
        status: response.status,
        message: `Discount code ${discountCodeId} updated`,
      };
    }

    const transient = response.status === 429 || response.status >= 500;
    const message = await response.text().catch(() => "");
    return {
      ok: false,
      transient,
      status: response.status,
      message: message || `Givebutter PATCH failed with ${response.status}`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      transient: true,
      status: 0,
      message: `Givebutter PATCH network error: ${message}`,
    };
  } finally {
    clearTimeout(timeout);
  }
};

const retainOrArchiveTransient = async (
  supabase: SupabaseClient,
  queue: QueueName,
  msg: QueueMessage,
  detail: string,
): Promise<QueueDisposition> => {
  if (msg.read_ct < MAX_IDLE_READ_COUNT) {
    console.warn(`[givebutter-queue-consumer] Preserving ${queue} msg ${msg.msg_id}: ${detail}`);
    return "transient_retained";
  }

  console.error(
    `[givebutter-queue-consumer] Archiving ${queue} msg ${msg.msg_id} after ${msg.read_ct} reads: ${detail}`,
  );
  const archived = await archiveQueueMessage(supabase, queue, msg.msg_id);
  return archived ? "archived" : "archive_failed";
};

const processRefundApply = async (
  supabase: SupabaseClient,
  msg: QueueMessage,
  payload: RefundApplyMessage,
): Promise<QueueDisposition> => {
  // Coerce the producer payload safely. If refunded_at is set but bogus
  // (e.g. empty string, unparseable), default to now and log the skew so
  // operators can spot a producer-side data issue.
  let refundedAt: string;
  if (payload.refunded_at && typeof payload.refunded_at === "string" && payload.refunded_at.length > 0) {
    const parsed = Date.parse(payload.refunded_at);
    if (Number.isNaN(parsed)) {
      console.warn(
        `[givebutter-queue-consumer] Unparseable refunded_at in refund message; ` +
          `defaulting to now. Raw value: ${JSON.stringify(payload.refunded_at)}`,
      );
      refundedAt = new Date().toISOString();
    } else {
      refundedAt = new Date(parsed).toISOString();
    }
  } else {
    refundedAt = new Date().toISOString();
  }
  const { data: payments, error: paymentError } = await supabase
    .from("payments")
    .select("id, payment_status, user_id")
    .eq("givebutter_transaction_id", payload.transaction_id);

  if (paymentError) {
    return retainOrArchiveTransient(
      supabase,
      "gb_refund_apply",
      msg,
      `payment lookup failed for transaction ${payload.transaction_id}: ${paymentError.message}`,
    );
  }

  const paymentRows = (payments ?? []) as PaymentRow[];
  if (paymentRows.length === 0) {
    console.error(
      `[givebutter-queue-consumer] Archiving refund msg ${msg.msg_id}: no local payment for transaction ${payload.transaction_id}`,
    );
    const archived = await archiveQueueMessage(supabase, "gb_refund_apply", msg.msg_id);
    return archived ? "archived" : "archive_failed";
  }

  let claimed = 0;
  let reconciliationCount = 0;
  const affectedUserIds = new Set<string>();
  // Derive the scholarship year from the refund timestamp, not the wall clock,
  // so year-boundary refunds and replays of older events resolve correctly.
  const refundYear = new Date(refundedAt).getFullYear();

  const findRefundScholarship = async (
    userId: string,
  ): Promise<{ scholarship: ScholarshipRow; needsLocalRevert: boolean } | { error: string } | null> => {
    const { data: pendingScholarship, error: pendingScholarshipError } = await supabase
      .from("scholarships")
      .select("id, givebutter_discount_code_id, givebutter_active, used_at")
      .eq("user_id", userId)
      .eq("year", refundYear)
      .eq("status", "assigned")
      // NULL-safe: legacy rows may have givebutter_active=NULL which is
      // functionally inactive. PostgreSQL treats NULL IN (false, NULL) as
      // NULL (unknown), not TRUE, so .in() silently misses those rows.
      // Use .or() which emits an explicit IS NULL check.
      .or("givebutter_active.is.null,givebutter_active.eq.false")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pendingScholarshipError) {
      return {
        error: `scholarship lookup failed for user ${userId}: ${pendingScholarshipError.message}`,
      };
    }

    // The refund handler clears used_at when reverting, so a prior revert
    // attempt that succeeded locally but failed on the Givebutter API call
    // would leave used_at=NULL here. Retries must still find the row.
    if (pendingScholarship) {
      return {
        scholarship: pendingScholarship as ScholarshipRow,
        needsLocalRevert: false,
      };
    }

    const { data: unusedActiveScholarship, error: unusedActiveError } = await supabase
      .from("scholarships")
      .select("id, givebutter_discount_code_id, givebutter_active, used_at")
      .eq("user_id", userId)
      .eq("year", refundYear)
      .eq("status", "assigned")
      .eq("givebutter_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (unusedActiveError) {
      return {
        error: `scholarship lookup failed for user ${userId}: ${unusedActiveError.message}`,
      };
    }

    if (unusedActiveScholarship) {
      return {
        scholarship: unusedActiveScholarship as ScholarshipRow,
        needsLocalRevert: true,
      };
    }

    const { data: usedScholarship, error: usedScholarshipError } = await supabase
      .from("scholarships")
      .select("id, givebutter_discount_code_id, givebutter_active, used_at")
      .eq("user_id", userId)
      .eq("year", refundYear)
      .eq("status", "used")
      .lte("used_at", refundedAt)
      .order("used_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (usedScholarshipError) {
      return {
        error: `scholarship lookup failed for user ${userId}: ${usedScholarshipError.message}`,
      };
    }

    if (!usedScholarship) {
      return null;
    }

    return {
      scholarship: usedScholarship as ScholarshipRow,
      needsLocalRevert: true,
    };
  };

  for (const payment of paymentRows) {
    const canClaimRefund = payment.payment_status === "succeeded";
    const alreadyRefunded = payment.payment_status === "refunded";
    if (!canClaimRefund && !alreadyRefunded) {
      continue;
    }

    let affectedRows: Array<{
      id: string;
      user_id: string | null;
    }> = [{ id: payment.id, user_id: payment.user_id }];

    if (canClaimRefund) {
      const { data: updatedPayments, error: claimError } = await supabase
        .from("payments")
        .update({ payment_status: "refunded", refunded_at: refundedAt })
        .eq("id", payment.id)
        .in("payment_status", ["succeeded"])
        .select("id, user_id");

      if (claimError) {
        return retainOrArchiveTransient(
          supabase,
          "gb_refund_apply",
          msg,
          `payment claim failed for ${payment.id}: ${claimError.message}`,
        );
      }

      affectedRows = (updatedPayments ?? []) as Array<{
        id: string;
        user_id: string | null;
      }>;
      if (affectedRows.length === 0) {
        // The conditional UPDATE returned 0 rows — another worker may have
        // already flipped the payment to refunded. Re-read to decide whether
        // to skip or still run reconciliation.
        const { data: rechecked, error: recheckError } = await supabase
          .from("payments")
          .select("payment_status, user_id")
          .eq("id", payment.id)
          .maybeSingle();
        if (recheckError) {
          return retainOrArchiveTransient(
            supabase,
            "gb_refund_apply",
            msg,
            `payment recheck failed for ${payment.id}: ${recheckError.message}`,
          );
        }
        const status = (rechecked as { payment_status?: string | null; user_id?: string | null } | null)
          ?.payment_status;
        if (status !== "refunded") continue; // still not claimable — skip
        // Payment is already refunded — run reconciliation below with the
        // re-checked user_id so downstream repair (dues, scholarships) still
        // happens for payments flipped by the other worker.
        affectedRows = [
          { id: payment.id, user_id: (rechecked as { user_id?: string | null } | null)?.user_id ?? null },
        ];
      }
      claimed++;
    }

    // Always run reconciliation for claimable and already-refunded payments.
    // All downstream updates (dues, bike rentals, scholarships) are idempotent,
    // so re-running them on retry recovers reversions a prior attempt dropped.
    reconciliationCount++;
    for (const row of affectedRows) {
      if (row.user_id) {
        affectedUserIds.add(row.user_id);
      } else {
        // Payment has no linked user (deleted account / unlinked record).
        // Try dues_payments for the user_id so scholarship reconciliation
        // isn't silently skipped for orphaned payments.
        const { data: duesUserRows, error: duesLookupError } = await supabase
          .from("dues_payments")
          .select("user_id")
          .eq("payment_id", payment.id)
          .not("user_id", "is", null)
          .limit(1);
        if (duesLookupError) {
          console.warn(
            `[givebutter-queue-consumer] Dues user_id lookup failed for payment ${payment.id}: ` +
              `${duesLookupError.message}; skipping orphaned-user recovery for this payment`,
          );
        } else {
          const fallback = duesUserRows?.[0] as { user_id: string } | undefined;
          if (fallback?.user_id) affectedUserIds.add(fallback.user_id);
        }
      }
    }

    const { error: duesError } = await supabase
      .from("dues_payments")
      .update({ refunded: true })
      .eq("payment_id", payment.id);
    if (duesError) {
      return retainOrArchiveTransient(
        supabase,
        "gb_refund_apply",
        msg,
        `dues refund update failed for payment ${payment.id}: ${duesError.message}`,
      );
    }
  }

  if (reconciliationCount > 0) {
    const { error: rentalError } = await supabase
      .from("bike_rentals")
      .update({
        status: "pending_payment",
        deposit_paid: false,
        updated_at: new Date().toISOString(),
      })
      .eq("payment_transaction_id", payload.transaction_id)
      .eq("status", "reserved");
    if (rentalError) {
      return retainOrArchiveTransient(
        supabase,
        "gb_refund_apply",
        msg,
        `bike rental revert failed for transaction ${payload.transaction_id}: ${rentalError.message}`,
      );
    }

    for (const userId of affectedUserIds) {
      const scholarshipState = await findRefundScholarship(userId);
      if (!scholarshipState) continue;
      if ("error" in scholarshipState) {
        return retainOrArchiveTransient(supabase, "gb_refund_apply", msg, scholarshipState.error);
      }

      const { scholarship: usedScholarship, needsLocalRevert } = scholarshipState;

      if (needsLocalRevert) {
        const { data: revertedUsedRows, error: scholarshipError } = await supabase
          .from("scholarships")
          .update({
            status: "assigned",
            used_at: null,
            givebutter_active: false,
          })
          .eq("id", usedScholarship.id)
          .eq("status", "used")
          .select("id");
        if (scholarshipError) {
          return retainOrArchiveTransient(
            supabase,
            "gb_refund_apply",
            msg,
            `scholarship revert failed for ${usedScholarship.id}: ${scholarshipError.message}`,
          );
        }

        // The scholarship left "used" concurrently (e.g. an admin expired it).
        // Skip reactivation so we don't re-enable a Givebutter code for a
        // scholarship that is no longer considered active locally.
        if ((revertedUsedRows ?? []).length === 0) {
          console.warn(
            `[givebutter-queue-consumer] Scholarship ${usedScholarship.id} no longer in 'used' state; ` +
              `skipping Givebutter code reactivation after concurrent status change`,
          );
          continue;
        }
      }

      // Always reactivate when a code is linked. The in-memory
      // givebutter_active flag may be stale, so gating on it could skip the
      // API call while still flipping the DB flag to true and desyncing state.
      const discountCodeId = usedScholarship.givebutter_discount_code_id;

      // Write the local snapshot FIRST so a failing Givebutter API call
      // doesn't leave the code reactivated externally while the local row
      // stays out of sync. On retry, the local state is already correct and
      // only the API call needs to re-run.
      const { data: revertedRows, error: scholarshipError } = await supabase
        .from("scholarships")
        .update({
          status: "assigned",
          used_at: null,
          givebutter_active: false,
          givebutter_last_synced_at: new Date().toISOString(),
        })
        .eq("id", usedScholarship.id)
        .eq("status", "assigned")
        .select("id");
      if (scholarshipError) {
        return retainOrArchiveTransient(
          supabase,
          "gb_refund_apply",
          msg,
          `scholarship revert failed for ${usedScholarship.id}: ${scholarshipError.message}`,
        );
      }

      if ((revertedRows ?? []).length === 0) {
        console.warn(
          `[givebutter-queue-consumer] Scholarship ${usedScholarship.id} status changed concurrently; ` +
            `skipped final sync and code reactivation`,
        );
        continue;
      }

      if (discountCodeId !== null) {
        const reactivation = await updateGivebutterDiscountCodeActive(discountCodeId, true);
        if (!reactivation.ok) {
          const message =
            `Givebutter code reactivation failed for scholarship ${usedScholarship.id} ` +
            `(code ${discountCodeId}): ${reactivation.message}`;
          if (reactivation.transient) {
            return retainOrArchiveTransient(supabase, "gb_refund_apply", msg, message);
          }

          console.error(`[givebutter-queue-consumer] ${message}`);
          const archived = await archiveQueueMessage(supabase, "gb_refund_apply", msg.msg_id);
          return archived ? "archived" : "archive_failed";
        }

        // Update givebutter_active to reflect the now-succeeded API call.
        // Guard with status so a concurrent change (e.g. admin expired the
        // scholarship) doesn't flip givebutter_active back to true on a
        // now-expired row.
        const { error: syncError } = await supabase
          .from("scholarships")
          .update({
            givebutter_active: true,
            givebutter_last_synced_at: new Date().toISOString(),
          })
          .eq("id", usedScholarship.id)
          .eq("status", "assigned");
        if (syncError) {
          return retainOrArchiveTransient(
            supabase,
            "gb_refund_apply",
            msg,
            `scholarship snapshot sync failed for ${usedScholarship.id}: ${syncError.message}`,
          );
        }
      }

      console.log(
        `[givebutter-queue-consumer] Scholarship ${usedScholarship.id} reverted after refund and Givebutter code ${discountCodeId ?? "none"} reactivated`,
      );
    }
  }

  console.log(
    `[givebutter-queue-consumer] Refund queue processed transaction ${payload.transaction_id}: claimed=${claimed} reconciled=${reconciliationCount} total_payments=${paymentRows.length}`,
  );
  const deleted = await deleteQueueMessage(supabase, "gb_refund_apply", msg.msg_id);
  return deleted ? "processed" : "transient_retained";
};

const processOrphanCodeCleanup = async (
  supabase: SupabaseClient,
  msg: QueueMessage,
  payload: OrphanCodeCleanupMessage,
): Promise<QueueDisposition> => {
  const result = await deleteGivebutterDiscountCode(payload.gb_code_id);

  if (result.ok) {
    console.log(
      `[givebutter-queue-consumer] Orphan Givebutter code ${payload.gb_code_id} cleanup ok: ${result.message}`,
    );
    const deleted = await deleteQueueMessage(supabase, "gb_orphan_code_cleanup", msg.msg_id);
    if (deleted) {
      return "processed";
    }

    console.error(
      `[givebutter-queue-consumer] Queue delete failed after remote cleanup for orphan msg ${msg.msg_id}; archiving to prevent a retry loop`,
    );
    const archived = await archiveQueueMessage(supabase, "gb_orphan_code_cleanup", msg.msg_id);
    return archived ? "archived" : "archive_failed";
  }

  if (result.status === -1) {
    if (msg.read_ct < MAX_IDLE_READ_COUNT) {
      console.warn(`[givebutter-queue-consumer] Preserving orphan cleanup msg ${msg.msg_id}: ${result.message}`);
      return "preserved";
    }
    console.error(
      `[givebutter-queue-consumer] Archiving orphan cleanup msg ${msg.msg_id} after ${msg.read_ct} reads: token still unavailable`,
    );
    const archived = await archiveQueueMessage(supabase, "gb_orphan_code_cleanup", msg.msg_id);
    return archived ? "archived" : "archive_failed";
  }

  if (result.transient && msg.read_ct < MAX_IDLE_READ_COUNT) {
    console.warn(
      `[givebutter-queue-consumer] Preserving orphan cleanup msg ${msg.msg_id} for retry after transient Givebutter failure ${result.status}: ${result.message}`,
    );
    return "transient_retained";
  }

  console.error(
    `[givebutter-queue-consumer] Archiving orphan cleanup msg ${msg.msg_id} after Givebutter failure ${result.status}: ${result.message}`,
  );
  const archived = await archiveQueueMessage(supabase, "gb_orphan_code_cleanup", msg.msg_id);
  return archived ? "archived" : "archive_failed";
};

const processMessage = async (
  supabase: SupabaseClient,
  queue: QueueName,
  msg: QueueMessage,
): Promise<QueueDisposition> => {
  console.log(`[givebutter-queue-consumer] ${queue} received msg_id=${msg.msg_id} read_ct=${msg.read_ct}`, msg.message);

  if (isSmokeTestMessage(queue, msg.message)) {
    const deleted = await deleteQueueMessage(supabase, queue, msg.msg_id);
    if (!deleted) {
      console.error(`[givebutter-queue-consumer] Failed to delete ${queue} smoke-test msg ${msg.msg_id}`);
      return "smoke_delete_failed";
    }
    return "smoke_deleted";
  }

  if (!isProductionMessage(queue, msg.message)) {
    const archived = await archiveQueueMessage(supabase, queue, msg.msg_id);
    return archived ? "archived" : "archive_failed";
  }

  if (queue === "gb_orphan_code_cleanup") {
    const payload = parseOrphanCodeCleanupMessage(msg.message);
    if (!payload) {
      const archived = await archiveQueueMessage(supabase, queue, msg.msg_id);
      return archived ? "archived" : "archive_failed";
    }
    return processOrphanCodeCleanup(supabase, msg, payload);
  }

  if (queue === "gb_refund_apply") {
    const payload = parseRefundApplyMessage(msg.message);
    if (!payload) {
      const archived = await archiveQueueMessage(supabase, queue, msg.msg_id);
      return archived ? "archived" : "archive_failed";
    }
    return processRefundApply(supabase, msg, payload);
  }

  if (msg.read_ct >= MAX_IDLE_READ_COUNT) {
    console.error(
      `[givebutter-queue-consumer] Archiving ${queue} msg ${msg.msg_id} after ${msg.read_ct} idle reads; dispatch is not deployed yet`,
    );
    const archived = await archiveQueueMessage(supabase, queue, msg.msg_id);
    return archived ? "archived" : "archive_failed";
  }

  console.warn(`[givebutter-queue-consumer] Preserving ${queue} msg ${msg.msg_id}; dispatch is not deployed yet`);
  return "preserved";
};

const emptyStats = (): QueueStats => ({
  read: 0,
  processed: 0,
  smokeDeleted: 0,
  smokeDeleteFailed: 0,
  preserved: 0,
  transientRetained: 0,
  archived: 0,
  archiveFailed: 0,
});

const applyDisposition = (stats: QueueStats, disposition: QueueDisposition): void => {
  switch (disposition) {
    case "processed":
      stats.processed++;
      return;
    case "smoke_deleted":
      stats.smokeDeleted++;
      return;
    case "smoke_delete_failed":
      stats.smokeDeleteFailed++;
      return;
    case "preserved":
      stats.preserved++;
      return;
    case "transient_retained":
      stats.transientRetained++;
      return;
    case "archived":
      stats.archived++;
      return;
    case "archive_failed":
      stats.archiveFailed++;
      return;
  }
};

Deno.serve(async () => {
  const frozen = legacyWriteFreezeResponse(Deno.env.get("LEGACY_WRITE_FREEZE"));
  if (frozen) return frozen;

  const supabase = getSupabase();
  if (!supabase) {
    return jsonResponse(
      { ok: false, error: "Server misconfigured" },
      {
        status: 500,
      },
    );
  }

  const summary = Object.fromEntries(QUEUES.map((queue) => [queue, emptyStats()])) as QueueSummary;

  for (const queue of QUEUES) {
    const messages = await readQueue(supabase, queue);
    summary[queue].read = messages.length;
    for (const msg of messages) {
      applyDisposition(summary[queue], await processMessage(supabase, queue, msg));
    }
  }

  return jsonResponse({ ok: true, summary });
});
