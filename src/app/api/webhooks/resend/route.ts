import { type NextRequest, NextResponse } from "next/server";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { getDefaultOrgId } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import {
  applicationAuditLogs,
  applicationMessages,
  applications,
  emailBroadcastRecipients,
  emailLogs,
  interviewers,
  profiles,
  webhookLogs,
} from "@/lib/drizzle/schema/schema";
import { sendEmail } from "@/lib/email/client";
import { fetchEmailBaseContent } from "@/lib/email/email-content";
import { InterviewReplyForwardEmail } from "@/lib/email/templates/interview-reply-forward";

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

  const orgId = await getDefaultOrgId();

  // Log the webhook for debugging
  let webhookLogId: string | null = null;
  try {
    const payload = JSON.parse(rawPayload);
    const [webhookLog] = await db
      .insert(webhookLogs)
      .values({
        provider: "resend",
        eventType: payload.type || "unknown",
        payload,
        processingStatus: "pending",
        orgId,
      })
      .returning({ id: webhookLogs.id });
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
        "email.delivered": "deliveredAt",
        "email.opened": "openedAt",
        "email.clicked": "clickedAt",
        "email.bounced": "bouncedAt",
        "email.complained": "bouncedAt",
      } as const;
      const eventType = payload.type as keyof typeof eventFieldMap;
      const updateField = eventFieldMap[eventType];

      if (broadcastId && email && updateField) {
        // Update the email_broadcast_recipients record
        try {
          await db
            .update(emailBroadcastRecipients)
            .set({ [updateField]: new Date().toISOString() })
            .where(
              and(eq(emailBroadcastRecipients.broadcastId, broadcastId), eq(emailBroadcastRecipients.email, email)),
            );
        } catch (recipientUpdateError) {
          logError(recipientUpdateError, {
            action: "webhook:resend",
            extra: { broadcastId, email, eventType },
          });
        }
      }

      // Also update email_logs for backward compatibility (only for open/click)
      if (email && broadcastId && (eventType === "email.opened" || eventType === "email.clicked")) {
        const logFieldMap = {
          "email.opened": "openedAt",
          "email.clicked": "clickedAt",
        } as const;
        const logUpdateField = logFieldMap[eventType];

        try {
          await db
            .update(emailLogs)
            .set({ [logUpdateField]: new Date().toISOString() })
            .where(eq(emailLogs.broadcastId, broadcastId));
        } catch (logUpdateError) {
          logError(logUpdateError, { action: "webhook:resend", extra: { broadcastId, eventType } });
        }
      }

      if (webhookLogId) {
        await db
          .update(webhookLogs)
          .set({ processingStatus: "processed", processedAt: new Date().toISOString() })
          .where(eq(webhookLogs.id, webhookLogId));
      }
      return NextResponse.json({ received: true, processed: true, type: payload.type });
    }

    // Only process inbound emails for the rest
    if (payload.type !== "email.received") {
      if (webhookLogId) {
        await db
          .update(webhookLogs)
          .set({ processingStatus: "processed", processedAt: new Date().toISOString() })
          .where(eq(webhookLogs.id, webhookLogId));
      }
      return NextResponse.json({ received: true, processed: false });
    }

    // Extract application ID from reply-to address
    const applicationId = extractApplicationId(payload.data.to);
    if (!applicationId) {
      if (webhookLogId) {
        await db
          .update(webhookLogs)
          .set({
            processingStatus: "failed",
            errorMessage: "No application ID in to address",
            processedAt: new Date().toISOString(),
          })
          .where(eq(webhookLogs.id, webhookLogId));
      }
      return NextResponse.json({ error: "Invalid reply address" }, { status: 400 });
    }

    // Verify the application exists
    const application = await db.query.applications.findFirst({
      columns: { id: true, userId: true },
      where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
    });

    if (!application) {
      if (webhookLogId) {
        await db
          .update(webhookLogs)
          .set({
            processingStatus: "failed",
            errorMessage: "Application not found",
            processedAt: new Date().toISOString(),
          })
          .where(eq(webhookLogs.id, webhookLogId));
      }
      return NextResponse.json({ error: "Application not found" }, { status: 404 });
    }

    // Store the inbound message
    try {
      await db.insert(applicationMessages).values({
        applicationId,
        direction: "inbound",
        fromEmail: payload.data.from,
        toEmail: payload.data.to[0] || "",
        subject: payload.data.subject || "(No subject)",
        body: payload.data.text || payload.data.html || "",
        resendId: payload.data.email_id,
        orgId,
      });
    } catch (msgError) {
      logError(msgError, { action: "webhook:resend" });
    }

    // Forward reply to the assigned interviewer
    const appWithInterviewer = await db.query.applications.findFirst({
      columns: { assignedInterviewerId: true },
      where: eq(applications.id, applicationId),
    });

    if (appWithInterviewer?.assignedInterviewerId) {
      // Look up the interviewer's user_id, then get their email
      const interviewerRecord = await db.query.interviewers.findFirst({
        columns: { userId: true },
        where: eq(interviewers.id, appWithInterviewer.assignedInterviewerId),
      });

      if (interviewerRecord) {
        const interviewerProfile = await db.query.profiles.findFirst({
          columns: { email: true },
          where: and(eq(profiles.id, interviewerRecord.userId), eq(profiles.orgId, orgId)),
        });

        if (interviewerProfile?.email) {
          const messageBody = payload.data.text || payload.data.html || "(No content)";
          const fromEmail = payload.data.from;
          const replyToAddress = `reply-${applicationId}@${process.env.RESEND_INBOUND_DOMAIN || "inbound.example.com"}`;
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
            orgId,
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
    try {
      await db.insert(applicationAuditLogs).values({
        applicationId,
        action: "message_received",
        details: { from: payload.data.from, subject: payload.data.subject },
        orgId,
      });
    } catch (auditError) {
      logError(auditError, { action: "webhook:resend" });
    }

    // Update webhook log as processed
    if (webhookLogId) {
      await db
        .update(webhookLogs)
        .set({ processingStatus: "processed", processedAt: new Date().toISOString() })
        .where(eq(webhookLogs.id, webhookLogId));
    }

    return NextResponse.json({ received: true, processed: true, applicationId });
  } catch (error) {
    if (webhookLogId) {
      await db
        .update(webhookLogs)
        .set({
          processingStatus: "failed",
          errorMessage: error instanceof Error ? error.message : "Unknown error",
          processedAt: new Date().toISOString(),
        })
        .where(eq(webhookLogs.id, webhookLogId));
    }
    logError(error, { action: "webhook:resend" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Processing failed" }, { status: 500 });
  }
}
