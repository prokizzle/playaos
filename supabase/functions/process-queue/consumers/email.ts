import { AwsClient } from "https://esm.sh/aws4fetch@1";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

import { buildEmailLogRow } from "./email-log.ts";

// `supabase` is the service-role client created in index.ts (same @supabase/supabase-js@2).
export async function processEmailMessage(message: Record<string, unknown>, supabase: SupabaseClient): Promise<void> {
  const { to, subject, html, from, replyTo, emailType, orgId, memberId, broadcastId } = message as {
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
  const loggable =
    typeof orgId === "string" && orgId.length > 0 && typeof emailType === "string" && emailType.length > 0;

  let sesMessageId: string | null = null;
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  if (resendApiKey) {
    await sendViaResend({ to, subject, html, from, replyTo, apiKey: resendApiKey });
  } else {
    sesMessageId = await sendViaSes({ to, subject, html, from, replyTo }, loggable);
  }

  if (!loggable) return;

  // Log AFTER a successful send. Swallow write errors: the send already happened, so a
  // failed log must NOT rethrow (that would trigger pgmq redelivery + a duplicate send).
  try {
    const row = buildEmailLogRow({ orgId, emailType, subject, memberId, broadcastId }, sesMessageId);
    const { error } = await supabase.from("email_logs").insert(row);
    if (error) console.error("email_logs insert failed (swallowed):", error);
  } catch (err) {
    console.error("email_logs insert threw (swallowed):", err);
  }
}

// ---------------------------------------------------------------------------
// SES (default)
// ---------------------------------------------------------------------------

interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  from: string;
  replyTo?: string;
}

async function sendViaSes(payload: EmailPayload, attachConfigSet: boolean): Promise<string | null> {
  const region = Deno.env.get("AWS_REGION") ?? "us-east-1";
  const accessKeyId = Deno.env.get("AWS_ACCESS_KEY_ID_SES");
  const secretAccessKey = Deno.env.get("AWS_SECRET_ACCESS_KEY_SES");

  if (!accessKeyId || !secretAccessKey) {
    throw new Error("Missing AWS_ACCESS_KEY_ID_SES or AWS_SECRET_ACCESS_KEY_SES");
  }

  const aws = new AwsClient({ accessKeyId, secretAccessKey, region, service: "ses" });

  // SES v2 SendEmail uses the v2 endpoint
  const url = `https://email.${region}.amazonaws.com/v2/email/outbound-emails`;
  const configurationSet = Deno.env.get("SES_CONFIGURATION_SET");

  const body: Record<string, unknown> = {
    FromEmailAddress: payload.from,
    Destination: { ToAddresses: [payload.to] },
    ReplyToAddresses: payload.replyTo ? [payload.replyTo] : undefined,
    Content: {
      Simple: {
        Subject: { Data: payload.subject, Charset: "UTF-8" },
        Body: { Html: { Data: payload.html, Charset: "UTF-8" } },
      },
    },
  };
  if (configurationSet && attachConfigSet) body.ConfigurationSetName = configurationSet;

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
  const json = (await response.json().catch(() => null)) as { MessageId?: string } | null;
  return json?.MessageId ?? null;
}

// ---------------------------------------------------------------------------
// Resend (global override)
// ---------------------------------------------------------------------------

async function sendViaResend(payload: EmailPayload & { apiKey: string }): Promise<void> {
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
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Resend API error ${response.status}: ${errorBody}`);
  }
}
