import { AwsClient } from "https://esm.sh/aws4fetch@1";

/** Process a single email queue message. Uses Resend when RESEND_API_KEY is set, otherwise defaults to Amazon SES. */
export async function processEmailMessage(message: Record<string, unknown>): Promise<void> {
  const { to, subject, html, from, replyTo } = message as {
    to: string;
    subject: string;
    html: string;
    from: string;
    replyTo?: string;
  };

  // Resend: global override — if RESEND_API_KEY is set, all queued emails use Resend.
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  if (resendApiKey) {
    await sendViaResend({ to, subject, html, from, replyTo, apiKey: resendApiKey });
    return;
  }

  await sendViaSes({ to, subject, html, from, replyTo });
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

async function sendViaSes(payload: EmailPayload): Promise<void> {
  const region = Deno.env.get("AWS_REGION") ?? "us-east-1";
  const accessKeyId = Deno.env.get("AWS_ACCESS_KEY_ID_SES");
  const secretAccessKey = Deno.env.get("AWS_SECRET_ACCESS_KEY_SES");

  if (!accessKeyId || !secretAccessKey) {
    throw new Error("Missing AWS_ACCESS_KEY_ID_SES or AWS_SECRET_ACCESS_KEY_SES");
  }

  const aws = new AwsClient({ accessKeyId, secretAccessKey, region, service: "ses" });

  // SES v2 SendEmail uses the v2 endpoint
  const url = `https://email.${region}.amazonaws.com/v2/email/outbound-emails`;

  const body = {
    FromEmailAddress: payload.from,
    Destination: { ToAddresses: [payload.to] },
    ReplyToAddresses: payload.replyTo ? [payload.replyTo] : undefined,
    Content: {
      Simple: {
        Subject: { Data: payload.subject, Charset: "UTF-8" },
        Body: {
          Html: { Data: payload.html, Charset: "UTF-8" },
        },
      },
    },
  };

  const response = await aws.fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`SES API error ${response.status}: ${errorBody}`);
  }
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
