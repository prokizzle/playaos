import { type NextRequest, NextResponse } from "next/server";

import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { Webhook } from "svix";

import { processClerkEvent } from "@/lib/webhooks/clerk";

export async function POST(request: NextRequest) {
  const secret = process.env.CLERK_WEBHOOK_SECRET;
  if (!secret) {
    logError("CLERK_WEBHOOK_SECRET not configured", { action: "webhook:clerk" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  const rawBody = await request.text();
  const svixId = request.headers.get("svix-id") ?? "";
  const svixTimestamp = request.headers.get("svix-timestamp") ?? "";
  const svixSignature = request.headers.get("svix-signature") ?? "";

  let payload: { type: string; data: unknown };
  try {
    const wh = new Webhook(secret);
    payload = wh.verify(rawBody, {
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": svixSignature,
    }) as { type: string; data: unknown };
  } catch (err) {
    logWarning("Clerk webhook signature verification failed", {
      action: "webhook:clerk",
      extra: { error: err instanceof Error ? err.message : String(err) },
    });
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  try {
    await processClerkEvent(payload.type, payload);
    return NextResponse.json({ received: true });
  } catch (error) {
    logError(error, {
      action: "webhook:clerk",
      extra: { eventType: payload.type },
    });
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
