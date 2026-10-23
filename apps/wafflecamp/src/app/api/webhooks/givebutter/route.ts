import { type NextRequest, NextResponse } from "next/server";

import { logError, logWarning } from "@/lib/errors/logger";
import {
  GIVEBUTTER_HANDLED_EVENTS,
  givebutterWebhookEnvelopeSchema,
  givebutterWebhookEventSchema,
  processGivebutterPayment,
  processGivebutterRefundCreated,
  processGivebutterTicket,
} from "@/lib/webhooks/givebutter";
import { buildWebhookSignatureFailureContext, verifyGivebutterSignature } from "@/lib/webhooks/verify-signature";

import { goneForPlayaosBackend } from "../playaos-gone";

const HANDLED_EVENTS = new Set<string>(GIVEBUTTER_HANDLED_EVENTS);

export async function POST(request: NextRequest) {
  const signature = request.headers.get("signature") || "";
  const rawPayload = await request.text();

  // Verify signature
  const secret = process.env.GIVEBUTTER_WEBHOOK_SECRET;
  if (!secret) {
    logError("GIVEBUTTER_WEBHOOK_SECRET not configured", { action: "webhook:givebutter" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (!verifyGivebutterSignature(rawPayload, signature, secret)) {
    logWarning("Givebutter webhook signature verification failed", {
      action: "webhook:givebutter",
      extra: buildWebhookSignatureFailureContext({
        request,
        provider: "givebutter",
        signatureHeaderName: "signature",
        signature,
        payload: rawPayload,
      }),
    });
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  // Authenticated first (env secret only, no legacy DB) so the backend state is
  // not disclosed to unauthenticated callers.
  const gone = goneForPlayaosBackend("givebutter");
  if (gone) return gone;
  // Parse the raw payload once. JSON.parse can still throw on malformed JSON
  // (Givebutter could in principle send garbage with a valid signature if the
  // shared secret leaked) — surface that as a 400 rather than letting it
  // become a 500 with an unhelpful stack trace.
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawPayload);
  } catch (error) {
    logWarning("Givebutter webhook payload was not valid JSON", {
      action: "webhook:givebutter",
      extra: {
        payloadLength: rawPayload.length,
        error: error instanceof Error ? error.message : String(error),
      },
    });
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Branch on the event name BEFORE running the strict schema so that events
  // we don't have a processor for return 200 (Givebutter retries 4xx/5xx).
  // The envelope schema only requires `event: string`, so this stays safe
  // even when the rest of the body is wrong shape — we just don't act on it.
  const envelope = givebutterWebhookEnvelopeSchema.safeParse(parsed);
  if (!envelope.success) {
    logWarning("Givebutter webhook payload missing event field", {
      action: "webhook:givebutter",
      extra: { issues: envelope.error.issues, payloadLength: rawPayload.length },
    });
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  if (!HANDLED_EVENTS.has(envelope.data.event)) {
    // No-op for events we don't handle — keep 200 so Givebutter stops retrying.
    return NextResponse.json({ received: true });
  }

  const validated = givebutterWebhookEventSchema.safeParse(parsed);
  if (!validated.success) {
    logWarning("Givebutter webhook payload failed schema validation", {
      action: "webhook:givebutter",
      extra: {
        event: envelope.data.event,
        issues: validated.error.issues,
        payloadLength: rawPayload.length,
      },
    });
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  try {
    const payload = validated.data;
    if (
      (payload.event === "transaction.succeeded" || payload.event === "ticket.created") &&
      !process.env.GIVEBUTTER_API_TOKEN
    ) {
      logError("GIVEBUTTER_API_TOKEN not configured", {
        action: "webhook:givebutter",
      });
      return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
    }

    if (payload.event === "transaction.succeeded") {
      await processGivebutterPayment(payload, rawPayload);
    } else if (payload.event === "ticket.created") {
      await processGivebutterTicket(payload, rawPayload);
    } else if (payload.event === "refund.created") {
      await processGivebutterRefundCreated(payload, rawPayload);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    logError(error, { action: "webhook:givebutter" });
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
