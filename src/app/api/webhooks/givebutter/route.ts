import { type NextRequest, NextResponse } from "next/server";

import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";

import {
  type GivebutterPayload,
  type GivebutterTicketPayload,
  processGivebutterPayment,
  processGivebutterTicket,
} from "@/lib/webhooks/givebutter";
import { verifyGivebutterSignature } from "@/lib/webhooks/verify-signature";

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
      extra: {
        payloadPreview: rawPayload.slice(0, 1000),
        signatureReceived: `${signature.slice(0, 10)}...`,
        secretConfigured: true,
      },
    });
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  try {
    const payload = JSON.parse(rawPayload) as { event: string };

    if (payload.event === "transaction.succeeded") {
      await processGivebutterPayment(payload as GivebutterPayload, rawPayload);
    } else if (payload.event === "ticket.created") {
      await processGivebutterTicket(payload as GivebutterTicketPayload, rawPayload);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    logError(error, { action: "webhook:givebutter" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Processing failed" }, { status: 500 });
  }
}
