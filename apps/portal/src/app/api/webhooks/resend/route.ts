import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { emailLogs, webhookLogs } from "@playa-os/db/schema";
import { receiveApplicationReply } from "@playa-os/portal-data/applications/receive-reply";
import { logWarning } from "@playa-os/portal-infra/errors/logger";
import { verifyResendWebhook } from "@playa-os/portal-infra/webhooks/resend";
import { and, eq, sql } from "drizzle-orm";

// Mirrors the SES pipeline's status priority (public.apply_ses_event, see
// supabase/migrations/20260703123113_email_logs_delivery_status.sql): terminal states
// outrank delivered, which outranks the sent default. "rejected" is an SES-only status
// with no Resend equivalent, but is included so a stray legacy value still outranks delivered.
const STATUS_PRIORITY_CASE = sql`case ${emailLogs.status} when 'complained' then 5 when 'bounced' then 5 when 'rejected' then 5 when 'delivered' then 3 else 1 end`;
const EVENT_STATUS_PRIORITY: Record<string, number> = { bounced: 5, complained: 5, delivered: 3 };

interface ResendWebhookEvent {
  type: string;
  data: { email_id: string; bounce?: { type?: string } };
}

function isResendWebhookEvent(value: unknown): value is ResendWebhookEvent {
  if (!value || typeof value !== "object") return false;
  const type = (value as { type?: unknown }).type;
  const data = (value as { data?: unknown }).data as Record<string, unknown> | undefined;
  return typeof type === "string" && !!data && typeof data.email_id === "string";
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

/** Fields to apply to email_logs for each handled event type. email.sent is
 *  intentionally unhandled — status already defaults to "sent" at insert time
 *  (client.ts / the queue consumer), and a late "sent" event must not walk
 *  the row backwards past a delivered/bounced/complained state it may already be in. */
function updateForEvent(event: ResendWebhookEvent): Partial<typeof emailLogs.$inferInsert> | null {
  const now = new Date().toISOString();
  switch (event.type) {
    case "email.delivered":
      return { status: "delivered", deliveredAt: now };
    case "email.bounced":
      return { status: "bounced", bouncedAt: now, bounceType: event.data.bounce?.type ?? null };
    case "email.complained":
      return { status: "complained", complainedAt: now };
    case "email.opened":
      return { openedAt: now };
    case "email.clicked":
      return { clickedAt: now };
    default:
      return null;
  }
}

/**
 * Resend inbound delivery webhook (PLA-1060), served at /api/webhooks/resend.
 * Mirrors the Stripe/Givebutter routes: verify the Svix-format signature via the
 * svix SDK first, then apply the delivery-state update with dbAdmin (service-role —
 * webhooks are unauthenticated system callers). A single global RESEND_WEBHOOK_SECRET
 * is used (Resend, unlike Givebutter, is not provisioned per-org). Idempotency uses
 * the same (provider, provider_event_id) partial-unique index as the other webhook
 * routes, keyed on the svix-id delivery id.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    logWarning("Resend webhook is missing RESEND_WEBHOOK_SECRET", { action: "webhook:resend" });
    return Response.json({ error: "Webhook not configured" }, { status: 500 });
  }

  const svixId = request.headers.get("svix-id") ?? "";
  const svixTimestamp = request.headers.get("svix-timestamp") ?? "";
  const svixSignature = request.headers.get("svix-signature") ?? "";
  const rawPayload = await request.text();

  const parsed = verifyResendWebhook(
    rawPayload,
    { "svix-id": svixId, "svix-timestamp": svixTimestamp, "svix-signature": svixSignature },
    secret,
  );
  if (parsed === null) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }
  if (typeof parsed === "object" && "type" in parsed && parsed.type === "email.received") {
    if (process.env.RESEND_APPLICATION_REPLIES_ENABLED !== "true") {
      return Response.json(
        { error: "Inbound replies are not enabled" },
        {
          status: 503,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }
    return receiveApplicationReply(parsed, new URL(request.url).hostname);
  }
  if (!isResendWebhookEvent(parsed)) {
    return Response.json({ error: "Unexpected payload shape" }, { status: 400 });
  }
  const event = parsed;

  const log = await dbAdmin.query.emailLogs.findFirst({
    where: eq(emailLogs.providerMessageId, event.data.email_id),
    columns: { id: true, orgId: true },
  });
  if (!log) {
    // Not (yet) attributable: the webhook can race the email_logs insert (Resend's webhook
    // can arrive before the queue-consumer send path finishes logging it), or this is an
    // email sent before this column existed / a Resend test event. Mirrors the SES pipeline's
    // "send not logged yet" handling (supabase/functions/process-ses-events/index.ts) — a
    // retryable non-2xx rather than a permanent ack, so a race resolves on Resend's retry
    // rather than being silently dropped. A row that truly never arrives eventually stops
    // retrying per Resend's own backoff/give-up policy.
    return Response.json({ received: true, applied: false }, { status: 404 });
  }

  // Idempotency claim on the partial-unique (provider, provider_event_id) index, same
  // pattern as the Stripe route. On conflict, only a 'processed' row is a true duplicate.
  try {
    await dbAdmin.insert(webhookLogs).values({
      provider: "resend",
      eventType: event.type,
      payload: event as unknown as Record<string, unknown>,
      orgId: log.orgId,
      providerEventId: svixId,
      processingStatus: "pending",
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const existing = await dbAdmin.query.webhookLogs.findFirst({
      where: and(eq(webhookLogs.provider, "resend"), eq(webhookLogs.providerEventId, svixId)),
      columns: { processingStatus: true },
    });
    if (existing?.processingStatus === "processed") {
      return Response.json({ received: true, duplicate: true }, { status: 200 });
    }
    // Fall through to re-process a pending/failed prior attempt (transient-failure retry).
  }

  const update = updateForEvent(event);
  try {
    if (update) {
      // A status-bearing update (delivered/bounced/complained) is priority-guarded so a
      // late/out-of-order event can't clobber a higher-priority terminal state. opened/clicked
      // don't touch status, so they apply unconditionally. Either way the webhook is still
      // marked processed below — a guarded-away write is not a processing failure.
      const priority = update.status ? EVENT_STATUS_PRIORITY[update.status] : undefined;
      const where =
        priority !== undefined
          ? and(eq(emailLogs.id, log.id), sql`${STATUS_PRIORITY_CASE} < ${priority}`)
          : eq(emailLogs.id, log.id);
      await dbAdmin.update(emailLogs).set(update).where(where);
    }
    await dbAdmin
      .update(webhookLogs)
      .set({ processingStatus: "processed", processedAt: new Date().toISOString() })
      .where(and(eq(webhookLogs.provider, "resend"), eq(webhookLogs.providerEventId, svixId)));
  } catch (err) {
    logWarning("Resend webhook processing failed", {
      action: "webhook:resend",
      extra: { orgId: log.orgId, eventType: event.type, error: err instanceof Error ? err.message : "unknown" },
    });
    await dbAdmin
      .update(webhookLogs)
      .set({ processingStatus: "failed", errorMessage: err instanceof Error ? err.message : "unknown" })
      .where(and(eq(webhookLogs.provider, "resend"), eq(webhookLogs.providerEventId, svixId)))
      .catch(() => undefined);
    return Response.json({ error: "Processing failed" }, { status: 500 });
  }

  return Response.json({ received: true, applied: !!update }, { status: 200 });
}
