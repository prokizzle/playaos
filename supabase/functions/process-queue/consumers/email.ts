import { AwsClient } from "https://esm.sh/aws4fetch@1";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

import { buildEmailLogRow } from "./email-log.ts";
import { keyedEmailOptions } from "./email-idempotency.ts";
import { handleSendFailure } from "./email-retry.ts";
import {
  buildSesEmailRequestBody,
  type EmailPayload,
  isEmailLoggable,
} from "./email-send.ts";

// `supabase` is the service-role client created in index.ts (same @supabase/supabase-js@2).
export async function processEmailMessage(
  message: Record<string, unknown>,
  supabase: SupabaseClient,
): Promise<void> {
  if (Deno.env.get("PLAYAOS_DEMO_MODE") === "1") return;
  const {
    to,
    subject,
    html,
    from,
    replyTo,
    emailType,
    orgId,
    memberId,
    broadcastId,
  } = message as {
    to: string;
    subject: string;
    html: string;
    from: string;
    replyTo?: string;
    emailType: string;
    orgId: string;
    memberId?: string;
    broadcastId?: string;
  };

  // Only log + emit SES delivery events for sends we can attribute and correlate: an
  // email_logs row needs a non-empty org_id AND email_type. Org-less system sends (e.g.
  // marketplace replies with orgId="") and legacy in-flight messages missing email_type are
  // skipped — otherwise the insert fails and their SES events churn the queue to the DLQ.
  const loggable = isEmailLoggable({ orgId, emailType });

  let sesMessageId: string | null = null;
  let providerMessageId: string | null = null;
  const globalResendKey = Deno.env.get("RESEND_API_KEY");
  // Reply-only credentials never select Resend for ordinary queued mail.
  // An explicitly blank dedicated key fails closed instead of choosing another account.
  const resendApiKey = message.emailType === "interview_reply_forward"
    ? (Deno.env.get("RESEND_APPLICATION_REPLIES_API_KEY") ?? globalResendKey)
      ?.trim() || undefined
    : globalResendKey;
  const idempotencyKey = keyedEmailOptions(message, resendApiKey);
  try {
    if (resendApiKey) {
      providerMessageId = await sendViaResend({
        to,
        subject,
        html,
        from,
        replyTo,
        apiKey: resendApiKey,
        idempotencyKey,
      });
    } else {
      sesMessageId = await sendViaSes(
        { to, subject, html, from, replyTo },
        loggable,
      );
    }
  } catch (sendErr) {
    if (idempotencyKey) throw sendErr;
    // Record a durable email_retries row for attributable sends with content and ack — the
    // retry registry (6-step backoff), not pgmq's 3-read/DLQ path, owns retries here. Sends
    // that can't be recorded rethrow so pgmq redelivers / dead-letters. See handleSendFailure.
    if (
      await handleSendFailure(supabase, {
        loggable,
        orgId,
        to,
        subject,
        html,
        emailType,
        replyTo,
      }, sendErr)
    ) {
      return;
    }
    throw sendErr;
  }

  if (!loggable) return;

  // Log AFTER a successful send. Swallow write errors: the send already happened, so a
  // failed log must NOT rethrow (that would trigger pgmq redelivery + a duplicate send).
  try {
    const row = buildEmailLogRow({
      orgId,
      emailType,
      subject,
      memberId,
      broadcastId,
    }, { sesMessageId, providerMessageId });
    const { error } = await supabase.from("email_logs").insert(row);
    if (error) console.error("email_logs insert failed (swallowed):", error);
  } catch (err) {
    console.error("email_logs insert threw (swallowed):", err);
  }
}

// ---------------------------------------------------------------------------
// SES (default)
// ---------------------------------------------------------------------------

async function sendViaSes(
  payload: EmailPayload,
  attachConfigSet: boolean,
): Promise<string | null> {
  const region = Deno.env.get("AWS_REGION") ?? "us-east-1";
  const accessKeyId = Deno.env.get("AWS_ACCESS_KEY_ID_SES");
  const secretAccessKey = Deno.env.get("AWS_SECRET_ACCESS_KEY_SES");

  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      "Missing AWS_ACCESS_KEY_ID_SES or AWS_SECRET_ACCESS_KEY_SES",
    );
  }

  const aws = new AwsClient({
    accessKeyId,
    secretAccessKey,
    region,
    service: "ses",
  });

  // SES v2 SendEmail uses the v2 endpoint
  const url = `https://email.${region}.amazonaws.com/v2/email/outbound-emails`;
  const configurationSet = Deno.env.get("SES_CONFIGURATION_SET");
  const body = buildSesEmailRequestBody(payload, {
    attachConfigSet,
    configurationSet,
  });

  const response = await aws.fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`SES API error ${response.status}: ${errorBody}`);
  }

  // SES v2 SendEmail response: { "MessageId": "..." }
  const json = (await response.json().catch(() => null)) as {
    MessageId?: string;
  } | null;
  return json?.MessageId ?? null;
}

// ---------------------------------------------------------------------------
// Resend (global override)
// ---------------------------------------------------------------------------

async function sendViaResend(
  payload: EmailPayload & { apiKey: string; idempotencyKey?: string },
): Promise<string | null> {
  const body: Record<string, unknown> = {
    from: payload.from,
    to: payload.to,
    subject: payload.subject,
    html: payload.html,
  };
  if (payload.replyTo) body.reply_to = payload.replyTo;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${payload.apiKey}`,
      "Content-Type": "application/json",
      ...(payload.idempotencyKey
        ? { "Idempotency-Key": payload.idempotencyKey }
        : {}),
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Resend API error ${response.status}: ${errorBody}`);
  }

  const json = (await response.json().catch(() => null)) as
    | { id?: string }
    | null;
  return json?.id ?? null;
}
