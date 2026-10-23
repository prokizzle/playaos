import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import * as Sentry from "@sentry/nextjs";
import { forwardInboundEmail } from "../../../lib/email";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const apiKey = process.env.RESEND_API_KEY;
  const secret = process.env.RESEND_WEBHOOK_SECRET;

  if (!apiKey || !secret) {
    Sentry.captureMessage(
      "inbound webhook called without RESEND_API_KEY or RESEND_WEBHOOK_SECRET",
      "warning",
    );
    return new NextResponse("not configured", { status: 503 });
  }

  // CRITICAL: read raw text — JSON parsing breaks signature verification.
  const payload = await req.text();

  const resend = new Resend(apiKey);

  let event: Awaited<ReturnType<typeof resend.webhooks.verify>>;
  try {
    event = resend.webhooks.verify({
      payload,
      headers: {
        id: req.headers.get("svix-id") ?? "",
        timestamp: req.headers.get("svix-timestamp") ?? "",
        signature: req.headers.get("svix-signature") ?? "",
      },
      webhookSecret: secret,
    });
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "webhook", op: "verify" },
    });
    return new NextResponse("invalid signature", { status: 400 });
  }

  try {
    if (event.type === "email.received") {
      const { data: emailData, error } = await resend.emails.receiving.get(
        event.data.email_id,
      );

      if (error || !emailData) {
        Sentry.captureMessage("inbound email body fetch returned no data", {
          level: "warning",
          extra: { email_id: event.data.email_id, error: error?.message },
        });
        // Still return 200 — we don't want Resend to retry indefinitely on
        // a transient body-fetch failure. Sentry will alert the team.
        return new NextResponse("ok", { status: 200 });
      }

      await forwardInboundEmail({
        from: emailData.from ?? event.data.from ?? "(unknown sender)",
        subject: emailData.subject ?? event.data.subject ?? null,
        text: emailData.text ?? null,
        html: emailData.html ?? null,
      });
    }
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "webhook", op: "process" },
    });
    // Still 200 — Resend retries on non-2xx and looping won't fix a bug
    // in our handler. The Sentry alert is the actionable signal.
  }

  return new NextResponse("ok", { status: 200 });
}
