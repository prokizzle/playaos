import { type NextRequest, NextResponse } from "next/server";

import { sendEmail } from "@/lib/email/client";
import { InterviewReplyForwardEmail } from "@/lib/email/templates/interview-reply-forward";
import { logError } from "@/lib/errors/logger";
import { fetchEmailBaseContent } from "@/lib/storyblok/email-content";
import { createServiceClient } from "@/lib/supabase/server";

import { createHmac, timingSafeEqual } from "node:crypto";

interface ResendInboundEmail {
  type: "email.received";
  created_at: string;
  data: {
    email_id: string;
    from: string;
    to: string[];
    subject: string;
    text?: string;
    html?: string;
    reply_to?: string;
  };
}

interface ResendEmailEvent {
  type: "email.delivered" | "email.opened" | "email.clicked" | "email.bounced" | "email.complained";
  created_at: string;
  data: {
    email_id: string;
    to: string[];
    tags?: { name: string; value: string }[];
  };
}

function verifyResendSignature(payload: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret) {
    return false;
  }

  // Resend uses svix-style signatures: "v1,base64signature"
  const parts = signature.split(",");
  if (parts.length < 2) {
    return false;
  }

  const signatureData = parts[1];
  if (!signatureData) {
    return false;
  }

  const expected = createHmac("sha256", secret).update(payload).digest("base64");

  try {
    return timingSafeEqual(Buffer.from(signatureData), Buffer.from(expected));
  } catch (error) {
    logError(error, { action: "webhook:resend.verifySignature" });
    return false;
  }
}

function extractApplicationId(toAddresses: string[]): string | null {
  // Look for reply-{uuid}@inbound.domain pattern
  const replyPattern = /^reply-([0-9a-f-]{36})@/i;

  for (const addr of toAddresses) {
    const match = addr.match(replyPattern);
    if (match) {
      return match[1];
    }
  }
  return null;
}

export async function POST(request: NextRequest) {
  const signature = request.headers.get("svix-signature");
  const rawPayload = await request.text();

  // Verify signature
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    logError("RESEND_WEBHOOK_SECRET not configured", { action: "webhook:resend" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (!verifyResendSignature(rawPayload, signature, secret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const supabase = createServiceClient();

  // Log the webhook for debugging
  let webhookLogId: string | null = null;
  try {
    const payload = JSON.parse(rawPayload);
    const { data: webhookLog } = await supabase
      .from("webhook_logs")
      .insert({
        provider: "resend",
        event_type: payload.type || "unknown",
        payload,
        processing_status: "pending",
      })
      .select("id")
      .single();
    webhookLogId = webhookLog?.id || null;
  } catch (e) {
    logError(e, { action: "webhook:resend" });
  }

  try {
    const payload: ResendInboundEmail = JSON.parse(rawPayload);

    // Handle email tracking events (delivered, opened, clicked, bounced)
    if (
      ["email.delivered", "email.opened", "email.clicked", "email.bounced", "email.complained"].includes(payload.type)
    ) {
      const eventPayload = payload as unknown as ResendEmailEvent;
      const email = eventPayload.data.to[0];

      // Find the broadcast_id from tags if present
      const broadcastTag = eventPayload.data.tags?.find((t) => t.name === "broadcast_id");
      const broadcastId = broadcastTag?.value;

      // Map event types to database fields
      const eventFieldMap = {
        "email.delivered": "delivered_at",
        "email.opened": "opened_at",
        "email.clicked": "clicked_at",
        "email.bounced": "bounced_at",
        "email.complained": "bounced_at",
      } as const;
      const eventType = payload.type as keyof typeof eventFieldMap;
      const updateField = eventFieldMap[eventType];

      if (broadcastId && email && updateField) {
        // Update the email_broadcast_recipients record
        const { error: recipientUpdateError } = await supabase
          .from("email_broadcast_recipients")
          .update({ [updateField]: new Date().toISOString() })
          .eq("broadcast_id", broadcastId)
          .eq("email", email);

        if (recipientUpdateError) {
          logError(recipientUpdateError, {
            action: "webhook:resend",
            extra: { broadcastId, email, eventType },
          });
        }
      }

      // Also update email_logs for backward compatibility (only for open/click)
      if (email && broadcastId && (eventType === "email.opened" || eventType === "email.clicked")) {
        const logFieldMap = {
          "email.opened": "opened_at",
          "email.clicked": "clicked_at",
        } as const;
        const logUpdateField = logFieldMap[eventType];

        const { error: logUpdateError } = await supabase
          .from("email_logs")
          .update({ [logUpdateField]: new Date().toISOString() })
          .eq("broadcast_id", broadcastId);

        if (logUpdateError) {
          logError(logUpdateError, { action: "webhook:resend", extra: { broadcastId, eventType } });
        }
      }

      if (webhookLogId) {
        await supabase
          .from("webhook_logs")
          .update({ processing_status: "processed", processed_at: new Date().toISOString() })
          .eq("id", webhookLogId);
      }
      return NextResponse.json({ received: true, processed: true, type: payload.type });
    }

    // Only process inbound emails for the rest
    if (payload.type !== "email.received") {
      if (webhookLogId) {
        await supabase
          .from("webhook_logs")
          .update({ processing_status: "processed", processed_at: new Date().toISOString() })
          .eq("id", webhookLogId);
      }
      return NextResponse.json({ received: true, processed: false });
    }

    // Extract application ID from reply-to address
    const applicationId = extractApplicationId(payload.data.to);
    if (!applicationId) {
      if (webhookLogId) {
        await supabase
          .from("webhook_logs")
          .update({
            processing_status: "failed",
            error_message: "No application ID in to address",
            processed_at: new Date().toISOString(),
          })
          .eq("id", webhookLogId);
      }
      return NextResponse.json({ error: "Invalid reply address" }, { status: 400 });
    }

    // Verify the application exists
    const { data: application } = await supabase
      .from("applications")
      .select("id, user_id")
      .eq("id", applicationId)
      .single();

    if (!application) {
      if (webhookLogId) {
        await supabase
          .from("webhook_logs")
          .update({
            processing_status: "failed",
            error_message: "Application not found",
            processed_at: new Date().toISOString(),
          })
          .eq("id", webhookLogId);
      }
      return NextResponse.json({ error: "Application not found" }, { status: 404 });
    }

    // Store the inbound message
    const { error: msgError } = await supabase.from("application_messages").insert({
      application_id: applicationId,
      direction: "inbound",
      from_email: payload.data.from,
      to_email: payload.data.to[0] || "",
      subject: payload.data.subject || "(No subject)",
      body: payload.data.text || payload.data.html || "",
      resend_id: payload.data.email_id,
    });

    if (msgError) {
      logError(msgError, { action: "webhook:resend" });
    }

    // Forward reply to the assigned interviewer
    const { data: appWithInterviewer } = await supabase
      .from("applications")
      .select("assigned_interviewer_id")
      .eq("id", applicationId)
      .single();

    if (appWithInterviewer?.assigned_interviewer_id) {
      // Look up the interviewer's user_id, then get their email
      const { data: interviewerRecord } = await supabase
        .from("interviewers")
        .select("user_id")
        .eq("id", appWithInterviewer.assigned_interviewer_id)
        .single();

      if (interviewerRecord) {
        const { data: interviewerProfile } = await supabase
          .from("profiles")
          .select("email")
          .eq("id", interviewerRecord.user_id)
          .single();

        if (interviewerProfile?.email) {
          const messageBody = payload.data.text || payload.data.html || "(No content)";
          const fromEmail = payload.data.from;
          const replyToAddress = `reply-${applicationId}@${process.env.RESEND_INBOUND_DOMAIN || "inbound.wafflecamp.com"}`;
          const baseContent = await fetchEmailBaseContent("published");

          const forwardResult = await sendEmail({
            to: interviewerProfile.email,
            subject: `Fwd: ${payload.data.subject || "Interview Reply"}`,
            react: InterviewReplyForwardEmail({
              fromEmail,
              messageBody,
              subject: payload.data.subject || "",
              baseContent,
            }),
            emailType: "interview_reply_forward",
            replyTo: replyToAddress,
          });

          if (!forwardResult.success) {
            logError("Failed to forward interview reply to interviewer", {
              action: "webhook:resend",
              extra: { applicationId, interviewerEmail: interviewerProfile.email, error: forwardResult.error },
            });
          }
        }
      }
    }

    // Create audit log entry
    const { error: auditError } = await supabase.from("application_audit_logs").insert({
      application_id: applicationId,
      action: "message_received",
      details: { from: payload.data.from, subject: payload.data.subject },
    });

    if (auditError) {
      logError(auditError, { action: "webhook:resend" });
    }

    // Update webhook log as processed
    if (webhookLogId) {
      await supabase
        .from("webhook_logs")
        .update({ processing_status: "processed", processed_at: new Date().toISOString() })
        .eq("id", webhookLogId);
    }

    return NextResponse.json({ received: true, processed: true, applicationId });
  } catch (error) {
    if (webhookLogId) {
      await supabase
        .from("webhook_logs")
        .update({
          processing_status: "failed",
          error_message: error instanceof Error ? error.message : "Unknown error",
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookLogId);
    }
    logError(error, { action: "webhook:resend" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Processing failed" }, { status: 500 });
  }
}
