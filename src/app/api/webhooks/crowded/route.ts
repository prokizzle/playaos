import { type NextRequest, NextResponse } from "next/server";

import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";

import { type CrowdedWebhookPayload, extractCrowdedProfileId } from "@/lib/payments/providers";
import {
  processCrowdedApplicationApproved,
  processCrowdedApplicationRejected,
  processCrowdedPaymentFailed,
  processCrowdedPaymentSucceeded,
  processCrowdedRefundProcessed,
} from "@/lib/webhooks/crowded";
import { verifyCrowdedSignature } from "@/lib/webhooks/verify-signature";

export async function POST(request: NextRequest) {
  const secret = process.env.CROWDED_WEBHOOK_SECRET;
  if (!secret) {
    logError("CROWDED_WEBHOOK_SECRET not configured", { action: "webhook:crowded" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  const rawPayload = await request.text();
  const signature = request.headers.get("x-crowded-signature") ?? "";

  if (!verifyCrowdedSignature(rawPayload, signature, secret)) {
    logWarning("Crowded webhook signature verification failed", {
      action: "webhook:crowded",
      extra: { signatureReceived: `${signature.slice(0, 10)}...` },
    });
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: CrowdedWebhookPayload;
  try {
    payload = JSON.parse(rawPayload) as CrowdedWebhookPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
    const event = payload.event;

    if (event === "payment.succeeded") {
      const crowdedIntentId = payload.crowded_intent_id;
      const crowdedPaymentId = payload.crowded_payment_id;
      if (!crowdedIntentId || !crowdedPaymentId) {
        logWarning("Crowded payment.succeeded missing required IDs", {
          action: "webhook:crowded",
          extra: { crowdedIntentId, crowdedPaymentId },
        });
        return NextResponse.json({ received: true });
      }
      await processCrowdedPaymentSucceeded({
        crowdedIntentId,
        crowdedPaymentId,
        profileId: extractCrowdedProfileId(payload) ?? undefined,
      });
    } else if (event === "payment.failed") {
      const crowdedIntentId = payload.crowded_intent_id;
      if (!crowdedIntentId) return NextResponse.json({ received: true });
      await processCrowdedPaymentFailed({
        crowdedIntentId,
        crowdedPaymentId: payload.crowded_payment_id ?? "",
      });
    } else if (event === "refund.processed") {
      const crowdedIntentId = payload.crowded_intent_id;
      if (!crowdedIntentId) return NextResponse.json({ received: true });
      await processCrowdedRefundProcessed({
        crowdedIntentId,
        crowdedPaymentId: payload.crowded_payment_id ?? "",
      });
    } else if (event === "application.approved") {
      if (!payload.chapter_id) return NextResponse.json({ received: true });
      await processCrowdedApplicationApproved({ crowdedChapterId: payload.chapter_id });
    } else if (event === "application.rejected") {
      if (!payload.chapter_id) return NextResponse.json({ received: true });
      await processCrowdedApplicationRejected({
        crowdedChapterId: payload.chapter_id,
        rejectionReason: payload.rejection_reason,
      });
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    logError(error, { action: "webhook:crowded", extra: { event: payload.event } });
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
