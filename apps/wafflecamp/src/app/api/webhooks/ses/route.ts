import { NextResponse } from "next/server";

import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

import { goneForPlayaosBackend } from "../playaos-gone";

type EmailLogUpdate = Database["public"]["Tables"]["email_logs"]["Update"];

interface SnsMessage {
  Type: "SubscriptionConfirmation" | "Notification" | "UnsubscribeConfirmation";
  TopicArn: string;
  Message: string;
  MessageId: string;
  Timestamp: string;
  SignatureVersion: string;
  Signature: string;
  SigningCertURL: string;
  SubscribeURL?: string;
}

interface SesEventRecord {
  eventType: "Send" | "Delivery" | "Bounce" | "Complaint" | "Open" | "Click";
  mail: {
    messageId: string;
    tags?: Record<string, string[]>;
  };
  bounce?: { bounceType: string; bounceSubType: string };
  complaint?: { complaintSubType: string };
}

function getTagValue(tags: Record<string, string[]> | undefined, key: string): string | undefined {
  return tags?.[key]?.[0];
}

/**
 * Validates SNS origin via TopicArn match and SigningCertURL domain check.
 * Does not perform full cryptographic signature verification.
 * Fails closed: rejects if AWS_SNS_SES_TOPIC_ARN is not configured.
 */
function validateSnsOrigin(message: SnsMessage): boolean {
  const expectedTopicArn = process.env.AWS_SNS_SES_TOPIC_ARN;
  if (!expectedTopicArn) {
    logWarning("AWS_SNS_SES_TOPIC_ARN not configured — rejecting SNS request", {
      action: "webhooks:ses.validate",
    });
    return false;
  }

  if (message.TopicArn !== expectedTopicArn) {
    logWarning("SNS TopicArn mismatch", {
      action: "webhooks:ses.validate",
      extra: { expected: expectedTopicArn, received: message.TopicArn },
    });
    return false;
  }

  // Signing cert must come from Amazon SNS (https://sns.<region>.amazonaws.com/...)
  if (message.SigningCertURL) {
    const certUrl = message.SigningCertURL;
    if (!certUrl.startsWith("https://sns.") || !certUrl.includes(".amazonaws.com/")) {
      logWarning("SNS SigningCertURL not from Amazon", {
        action: "webhooks:ses.validate",
        extra: { signingCertURL: certUrl },
      });
      return false;
    }
  }

  return true;
}

async function updateEmailLog(emailLogId: string, values: EmailLogUpdate, action: string): Promise<boolean> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("email_logs")
    .update(values)
    .eq("id", emailLogId)
    .select("id")
    .maybeSingle();

  if (error) {
    logError(new Error(`Failed to update email_logs: ${error.message}`), {
      action,
      extra: { emailLogId, code: error.code },
    });
    return false;
  }

  if (!data) {
    logWarning("email_logs row not found for update", { action, extra: { emailLogId } });
    return false;
  }

  return true;
}

export async function POST(request: Request) {
  const body = await request.text();
  let message: SnsMessage;

  try {
    message = JSON.parse(body) as SnsMessage;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!validateSnsOrigin(message)) {
    return NextResponse.json({ error: "Invalid SNS origin" }, { status: 403 });
  }

  // Origin validated first (env only, no legacy DB) so the backend state is not
  // disclosed to unauthenticated callers, and before confirming any subscription.
  const gone = goneForPlayaosBackend("ses");
  if (gone) return gone;

  if (message.Type === "SubscriptionConfirmation" && message.SubscribeURL) {
    logInfo("Confirming SNS subscription", { action: "webhooks:ses", extra: { topicArn: message.TopicArn } });
    try {
      const confirmResponse = await fetch(message.SubscribeURL);
      if (!confirmResponse.ok) {
        logError(new Error(`SNS subscription confirmation failed: HTTP ${confirmResponse.status}`), {
          action: "webhooks:ses.confirm",
          extra: { topicArn: message.TopicArn, status: confirmResponse.status },
        });
        return NextResponse.json({ error: "Subscription confirmation failed" }, { status: 502 });
      }
      logInfo("SNS subscription confirmed", { action: "webhooks:ses.confirm" });
      return NextResponse.json({ confirmed: true });
    } catch (error) {
      logError(error, { action: "webhooks:ses.confirm", extra: { topicArn: message.TopicArn } });
      return NextResponse.json({ error: "Subscription confirmation failed" }, { status: 502 });
    }
  }

  if (message.Type !== "Notification") {
    return NextResponse.json({ skipped: true });
  }

  let event: SesEventRecord;
  try {
    event = JSON.parse(message.Message) as SesEventRecord;
  } catch {
    logWarning("Failed to parse SES event from SNS message", { action: "webhooks:ses" });
    return NextResponse.json({ error: "Invalid SES event" }, { status: 400 });
  }

  const emailLogId = getTagValue(event.mail.tags, "emailLogId");
  if (!emailLogId) {
    return NextResponse.json({ skipped: true, reason: "no emailLogId tag" });
  }

  const now = new Date().toISOString();
  let updated = true;

  switch (event.eventType) {
    case "Send":
      updated = await updateEmailLog(emailLogId, { status: "sent", sent_at: now }, "webhooks:ses.send");
      break;

    case "Delivery":
      updated = await updateEmailLog(emailLogId, { status: "delivered" }, "webhooks:ses.delivery");
      break;

    case "Bounce":
      updated = await updateEmailLog(
        emailLogId,
        { status: "bounced", error: `${event.bounce?.bounceType}: ${event.bounce?.bounceSubType}` },
        "webhooks:ses.bounce",
      );
      logWarning(`Email bounced: ${event.bounce?.bounceType}`, {
        action: "webhooks:ses.bounce",
        extra: { emailLogId },
      });
      break;

    case "Complaint":
      updated = await updateEmailLog(
        emailLogId,
        { status: "complained", error: event.complaint?.complaintSubType ?? "complaint" },
        "webhooks:ses.complaint",
      );
      logWarning("Email complaint received", { action: "webhooks:ses.complaint", extra: { emailLogId } });
      break;

    case "Open":
      updated = await updateEmailLog(emailLogId, { opened_at: now }, "webhooks:ses.open");
      break;

    case "Click":
      updated = await updateEmailLog(emailLogId, { clicked_at: now }, "webhooks:ses.click");
      break;

    default:
      logInfo(`Unhandled SES event type: ${event.eventType}`, { action: "webhooks:ses" });
  }

  if (!updated) {
    return NextResponse.json({ error: "Failed to update email log" }, { status: 500 });
  }

  return NextResponse.json({ processed: true, eventType: event.eventType });
}
