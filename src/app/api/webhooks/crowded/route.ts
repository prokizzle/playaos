import { type NextRequest, NextResponse } from "next/server";

import { logError, logWarning } from "@/lib/errors/logger";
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

  const payload = JSON.parse(rawPayload) as Record<string, unknown>;

  try {
    const event = payload.event as string;

    if (event === "payment.succeeded") {
      await processCrowdedPaymentSucceeded({
        crowdedIntentId: payload.crowded_intent_id as string,
        crowdedPaymentId: payload.crowded_payment_id as string,
      });
    } else if (event === "payment.failed") {
      await processCrowdedPaymentFailed({
        crowdedIntentId: payload.crowded_intent_id as string,
        crowdedPaymentId: payload.crowded_payment_id as string,
      });
    } else if (event === "refund.processed") {
      await processCrowdedRefundProcessed({
        crowdedIntentId: payload.crowded_intent_id as string,
        crowdedPaymentId: payload.crowded_payment_id as string,
      });
    } else if (event === "application.approved") {
      await processCrowdedApplicationApproved({
        crowdedChapterId: payload.chapter_id as string,
      });
    } else if (event === "application.rejected") {
      await processCrowdedApplicationRejected({
        crowdedChapterId: payload.chapter_id as string,
        rejectionReason: payload.rejection_reason as string | undefined,
      });
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    logError(error, { action: "webhook:crowded", extra: { event: payload.event } });
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
