import { z } from "zod";

import { sendEmail } from "@/lib/email/client";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { GivebutterClient } from "@/lib/givebutter/client";
import { applyRefundToPayment as applyRefundImpl, type RefundPayer } from "@/lib/givebutter/processors/apply-refund";
import { beginGivebutterWebhookLog, getGivebutterActivityId } from "@/lib/givebutter/processors/helpers";
import { processGivebutterPayment as processPaymentImpl } from "@/lib/givebutter/processors/process-payment";
import { processGivebutterTicket as processTicketImpl } from "@/lib/givebutter/processors/process-ticket";
import { sendPush } from "@/lib/notifications/push";
import { createServiceClient } from "@/lib/supabase/server";
import type { Database, Json } from "@/types/database";

// --- Zod schemas for Givebutter webhook payloads ---
// Givebutter signs the request body, but the signature only proves the bytes
// came from Givebutter — it does NOT prove the shape is what we expect. These
// schemas run after signature verification so we never feed malformed payloads
// into downstream processors (which previously trusted JSON.parse + casts).

export const GIVEBUTTER_WEBHOOK_EVENTS = {
  transactionSucceeded: "transaction.succeeded",
  ticketCreated: "ticket.created",
  refundCreated: "refund.created",
} as const;

export const GIVEBUTTER_HANDLED_EVENTS = [
  GIVEBUTTER_WEBHOOK_EVENTS.transactionSucceeded,
  GIVEBUTTER_WEBHOOK_EVENTS.ticketCreated,
  GIVEBUTTER_WEBHOOK_EVENTS.refundCreated,
] as const;

const isoTimestampSchema = z.string().datetime({ offset: true });

const givebutterLineItemSchema = z
  .object({
    type: z.string(),
    subtype: z.string().optional(),
    description: z.string(),
    price: z.number(), // dollars (not cents)
    discount: z.number(), // dollars (not cents)
    total: z.number(), // dollars (not cents)
    quantity: z.number(),
  })
  .passthrough();

const givebutterTransactionSchema = z
  .object({
    id: z.string(),
    amount: z.number(),
    line_items: z.array(givebutterLineItemSchema),
    refunded: z.boolean().optional(),
    refunded_at: isoTimestampSchema.nullable().optional(),
    captured: z.boolean().optional(),
    captured_at: isoTimestampSchema.nullable().optional(),
    fee: z.number().optional(),
    payout: z.number().optional(),
    donated: z.number().optional(),
    // Givebutter sometimes sends `0`/`1` instead of `false`/`true` here. Accept
    // either and normalize to boolean. Constrained to literal 0/1 so a future
    // payload shift (e.g. `2`, `NaN`) fails validation loudly instead of being
    // silently coerced to `true`.
    // fee_covered started as boolean (or 0/1), then Givebutter began sending
    // the actual dollar amount. Accept boolean or number; normalize to boolean.
    fee_covered: z
      .union([z.boolean(), z.number().min(0)])
      .optional()
      .transform((val) => (typeof val === "number" ? val > 0 : val)),
    is_recurring: z.boolean().optional(),
  })
  .passthrough();

export const givebutterPaymentSchema = z
  .object({
    event: z.literal(GIVEBUTTER_WEBHOOK_EVENTS.transactionSucceeded),
    data: z
      .object({
        id: z.string(),
        amount: z.number(),
        email: z.string(),
        first_name: z.string(),
        last_name: z.string(),
        payment_method: z.string(),
        status: z.string(),
        created_at: isoTimestampSchema,
        custom_fields: z
          .record(z.string(), z.string())
          .or(z.array(z.unknown()).max(0))
          .transform((val) => (Array.isArray(val) ? undefined : val))
          .optional(),
        transactions: z.array(givebutterTransactionSchema).optional(),
        // Query params passed through as custom data
        custom_rental_id: z.string().optional(),
      })
      .passthrough(),
  })
  .passthrough();

export const givebutterTicketSchema = z
  .object({
    event: z.literal(GIVEBUTTER_WEBHOOK_EVENTS.ticketCreated),
    data: z
      .object({
        id: z.string(),
        name: z.string(),
        email: z.string(),
        // Givebutter can send a null phone when the buyer didn't provide one.
        phone: z
          .string()
          .nullish()
          .transform((val) => val ?? undefined),
        price: z.number(), // dollars (not cents)
        title: z.string(),
        first_name: z.string(),
        last_name: z.string(),
        created_at: isoTimestampSchema,
        transaction_id: z.string(),
        description: z
          .string()
          .nullish()
          .transform((val) => val ?? undefined),
      })
      .passthrough(),
  })
  .passthrough();

export type GivebutterPayload = z.infer<typeof givebutterPaymentSchema>;
export type GivebutterTicketPayload = z.infer<typeof givebutterTicketSchema>;

export function categorizeGivebutterLineItem(title: string): string {
  const text = title.toLowerCase();
  if (text.includes("base") && text.includes("dues")) return "base_dues";
  if (text.includes("rv") || text.includes("amp") || text.includes("trailer")) return "rv_dues";
  if (text.includes("donat") || text.includes("gift")) return "donation";
  return "other";
}

type DuesType = Database["public"]["Enums"]["dues_type"];

/**
 * Determines the specific dues_type enum value from ticket title
 * Maps to PostgreSQL enum: 'base_dues', 'standard_dues', 'supporter_dues', 'patron_dues',
 * 'rv_30amp', 'rv_50amp', 'donation', 'other'
 */
export function determineGivebutterDuesType(title: string): DuesType {
  const text = title.toLowerCase();
  // Dues tiers (check specific tiers before generic "base")
  if (text.includes("patron")) return "patron_dues";
  if (text.includes("supporter")) return "supporter_dues";
  if (text.includes("standard")) return "standard_dues";
  if (text.includes("base") && text.includes("dues")) return "base_dues";
  // RV add-ons
  if (text.includes("50") && (text.includes("amp") || text.includes("rv"))) return "rv_50amp";
  if (text.includes("30") && (text.includes("amp") || text.includes("rv"))) return "rv_30amp";
  if (text.includes("rv") || text.includes("trailer")) return "rv_30amp"; // Default RV to 30amp
  // Other
  if (text.includes("donat") || text.includes("gift")) return "donation";
  return "other";
}

const nextDeps = (admin = createServiceClient()) => ({
  admin,
  client: new GivebutterClient(),
  sendEmail,
  sendPush,
  logInfo,
  logError,
  logWarning,
});

export const processGivebutterTicket = (payload: GivebutterTicketPayload, rawPayload: string, existingLogId?: string) =>
  processTicketImpl(nextDeps(), payload, rawPayload, existingLogId);

export const processGivebutterPayment = (payload: GivebutterPayload, rawPayload: string, existingLogId?: string) =>
  processPaymentImpl(nextDeps(), payload, rawPayload, existingLogId);

export const applyRefundToPayment = (
  admin: ReturnType<typeof createServiceClient>,
  paymentId: string,
  payer: RefundPayer,
  refundedAt: string,
  transactionId?: string,
  amount?: number,
): Promise<{ skipped: boolean }> =>
  applyRefundImpl(nextDeps(admin), paymentId, payer, refundedAt, transactionId, amount);

export const givebutterRefundSchema = z
  .object({
    event: z.literal(GIVEBUTTER_WEBHOOK_EVENTS.refundCreated),
    data: z
      .object({
        id: z.number(),
        type: z.string(),
        amount: z.number(),
        method: z.string(),
        reason: z.string(),
        status: z.string(),
        // Givebutter sends refund timestamps in two formats: ISO 8601 with TZ
        // offset OR space-separated `YYYY-MM-DD HH:MM:SS`. Normalize to ISO
        // before Zod datetime validation so safeParse catches failures cleanly.
        created_at: z.preprocess(
          (val) =>
            typeof val === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(val)
              ? `${val.replace(" ", "T")}Z`
              : val,
          isoTimestampSchema,
        ),
        updated_at: z.preprocess(
          (val) =>
            typeof val === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(val)
              ? `${val.replace(" ", "T")}Z`
              : val,
          isoTimestampSchema,
        ),
        transaction_id: z.number(),
      })
      .passthrough(),
  })
  .passthrough();

export type GivebutterRefundPayload = z.infer<typeof givebutterRefundSchema>;

/**
 * Discriminated union over all Givebutter webhook event types we handle.
 * Use this with `.safeParse()` in the webhook route after the envelope schema
 * has identified an event from GIVEBUTTER_HANDLED_EVENTS. Unknown events are
 * detected by the envelope schema and short-circuited before this strict
 * handled-event schema runs.
 */
export const givebutterWebhookEventSchema = z.discriminatedUnion("event", [
  givebutterPaymentSchema,
  givebutterTicketSchema,
  givebutterRefundSchema,
]);

export type GivebutterWebhookEvent = z.infer<typeof givebutterWebhookEventSchema>;

/**
 * Minimal envelope used only to detect events we don't have a processor
 * for. The webhook route uses this to no-op on unknown events without
 * triggering a 400 from the strict discriminated-union schema.
 */
export const givebutterWebhookEnvelopeSchema = z.object({ event: z.string() });

export async function processGivebutterRefundCreated(
  payload: GivebutterRefundPayload,
  rawPayload: string,
  existingLogId?: string,
) {
  const admin = createServiceClient();

  const parsedPayload = JSON.parse(rawPayload) as unknown as Json;
  const activityId = getGivebutterActivityId(parsedPayload);

  const logId = await beginGivebutterWebhookLog(admin, {
    existingLogId,
    eventType: payload.event,
    parsedPayload,
    givebutterActivityId: activityId,
  });

  try {
    const { error: insertError } = await admin.from("refund_events").insert({
      givebutter_refund_id: payload.data.id,
      givebutter_transaction_id: payload.data.transaction_id,
      amount: payload.data.amount,
      method: payload.data.method,
      reason: payload.data.reason,
      status: payload.data.status,
      refunded_at: new Date(
        // created_at is already ISO from z.preprocess on fresh delivery, but may
        // be space-separated on admin replay (stored raw payload bypasses schema).
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(payload.data.created_at)
          ? `${payload.data.created_at.replace(" ", "T")}Z`
          : payload.data.created_at,
      ).toISOString(),
      raw_payload: parsedPayload,
    });
    if (insertError) {
      if (insertError.code === "23505") {
        // Duplicate webhook delivery — row already exists, treat as success
        logInfo(`Duplicate refund.created for refund ${payload.data.id}, skipping`, {
          action: "processGivebutterRefundCreated",
        });
      } else {
        throw new Error(`Failed to insert refund_event: ${insertError.message}`);
      }
    }

    if (logId) {
      await admin
        .from("webhook_logs")
        .update({ processing_status: "processed", processed_at: new Date().toISOString() })
        .eq("id", logId);
    }
  } catch (error) {
    if (logId) {
      await admin
        .from("webhook_logs")
        .update({
          processing_status: "failed",
          error_message: error instanceof Error ? error.message : "Unknown error",
          processed_at: new Date().toISOString(),
        })
        .eq("id", logId);
    }
    throw error;
  }
}
