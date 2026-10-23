import { type NextRequest, NextResponse } from "next/server";

import { Webhook } from "svix";

import { sendEmail } from "@/lib/email/client";
import { isTrackedResendEvent, resendEventToEmailLogUpdate } from "@/lib/email/delivery-status";
import { InterviewReplyForwardEmail } from "@/lib/email/templates/interview-reply-forward";
import { withUnsubscribeUrl } from "@/lib/email/unsubscribe";
import { logError, logWarning } from "@/lib/errors/logger";
import { fetchEmailBaseContent } from "@/lib/storyblok/email-content";
import { createServiceClient } from "@/lib/supabase/server";
import { buildWebhookSignatureFailureContext } from "@/lib/webhooks/verify-signature";
import type { Database } from "@/types/database";

import { goneForPlayaosBackend } from "../playaos-gone";

type EmailBroadcastRecipientUpdate = Database["public"]["Tables"]["email_broadcast_recipients"]["Update"];
type EmailLogUpdate = Database["public"]["Tables"]["email_logs"]["Update"];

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
    bounce?: { type?: string; subType?: string; message?: string };
  };
}

/**
 * Verify a Resend webhook using the Svix scheme Resend actually signs with:
 * HMAC-SHA256 over `${svix-id}.${svix-timestamp}.${body}`, keyed on the
 * base64-decoded secret (the bytes after the `whsec_` prefix).
 *
 * The svix SDK also enforces the timestamp tolerance that makes captured
 * payloads non-replayable, and handles multiple space-separated signatures
 * so secret rotation doesn't drop deliveries mid-roll.
 */
function verifyResendSignature(payload: string, headers: SvixHeaders, secret: string): boolean {
  if (!headers.id || !headers.timestamp || !headers.signature) {
    return false;
  }

  try {
    new Webhook(secret).verify(payload, {
      "svix-id": headers.id,
      "svix-timestamp": headers.timestamp,
      "svix-signature": headers.signature,
    });
    return true;
  } catch {
    // Verification failures are expected traffic (probes, stale replays) and are
    // reported by the caller with full request context — don't double-log here.
    return false;
  }
}

interface SvixHeaders {
  readonly id: string | null;
  readonly timestamp: string | null;
  readonly signature: string | null;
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
  const svixHeaders: SvixHeaders = {
    id: request.headers.get("svix-id"),
    timestamp: request.headers.get("svix-timestamp"),
    signature,
  };
  const rawPayload = await request.text();

  // Verify signature
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    logError("RESEND_WEBHOOK_SECRET not configured", { action: "webhook:resend" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (!verifyResendSignature(rawPayload, svixHeaders, secret)) {
    logWarning("Resend webhook signature verification failed", {
      action: "webhook:resend",
      extra: buildWebhookSignatureFailureContext({
        request,
        provider: "resend",
        signatureHeaderName: "svix-signature",
        signature,
        payload: rawPayload,
      }),
    });
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  // Authenticated first (env secret only, no legacy DB) so the backend state is
  // not disclosed to unauthenticated callers.
  const gone = goneForPlayaosBackend("resend");
  if (gone) return gone;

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

      // Record when the event actually happened, not when we received it. Webhook
      // delivery is retried and can be backfilled, so receive time drifts from the
      // truth by however long the retry took.
      const occurredAt = eventPayload.created_at ?? new Date().toISOString();

      if (broadcastId && email && updateField) {
        // Scoped to the one recipient — matching on broadcast_id alone would
        // stamp every recipient in the broadcast on a single person's open.
        const { error: recipientUpdateError } = await supabase
          .from("email_broadcast_recipients")
          .update({ [updateField]: occurredAt } as EmailBroadcastRecipientUpdate)
          .eq("broadcast_id", broadcastId)
          .eq("email", email);

        if (recipientUpdateError) {
          logError(recipientUpdateError, {
            action: "webhook:resend",
            extra: { broadcastId, email, eventType },
          });
        }
      }

      // Resolve the event back to its email_logs row via the provider id the
      // drain recorded at send time. This is what carries delivery state for
      // transactional mail, which has no broadcast_id to match on.
      const emailLogUpdate = isTrackedResendEvent(eventType)
        ? resendEventToEmailLogUpdate(eventType, occurredAt, {
            bounceType: eventPayload.data.bounce?.type,
            bounceSubType: eventPayload.data.bounce?.subType,
          })
        : null;

      if (emailLogUpdate && eventPayload.data.email_id) {
        const { data: updated, error: logUpdateError } = await supabase
          .from("email_logs")
          .update(emailLogUpdate as EmailLogUpdate)
          .eq("provider_message_id", eventPayload.data.email_id)
          .select("id")
          .maybeSingle();

        if (logUpdateError) {
          logError(logUpdateError, {
            action: "webhook:resend.emailLog",
            extra: { providerMessageId: eventPayload.data.email_id, eventType },
          });
        } else if (!updated) {
          // Expected for anything sent before provider_message_id existed, and
          // for mail sent outside the drain. Warn rather than error.
          logWarning("No email_logs row for Resend provider_message_id", {
            action: "webhook:resend.emailLog",
            extra: { providerMessageId: eventPayload.data.email_id, eventType },
          });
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
      logError("No application ID in inbound email to address", {
        action: "webhook:resend",
        extra: { to: payload.data.to },
      });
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
      logError("Application not found for inbound email reply", {
        action: "webhook:resend",
        extra: { applicationId },
      });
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
      // assigned_interviewer_id is a FK to profiles.id — query profiles directly
      const { data: interviewerProfile } = await supabase
        .from("profiles")
        .select("email")
        .eq("id", appWithInterviewer.assigned_interviewer_id)
        .single();

      if (interviewerProfile?.email) {
        const messageBody = payload.data.text || payload.data.html || "(No content)";
        const fromEmail = payload.data.from;
        const replyToAddress = `reply-${applicationId}@${process.env.RESEND_INBOUND_DOMAIN || "inbound.wafflecamp.com"}`;
        const rawBase = await fetchEmailBaseContent("published");
        const baseContent = (await withUnsubscribeUrl(rawBase, appWithInterviewer.assigned_interviewer_id)) ?? rawBase;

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
