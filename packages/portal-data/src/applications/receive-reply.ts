import "server-only";

import { dbAdmin } from "@playa-os/db/client";
import { applicationMessages, applications } from "@playa-os/db/schema/applications";
import { migrationIdMap } from "@playa-os/db/schema/bm-sync";
import { organizations } from "@playa-os/db/schema/organizations";
import { profiles } from "@playa-os/db/schema/profiles";
import { webhookLogs } from "@playa-os/db/schema/webhooks-integrations";
import { logWarning } from "@playa-os/portal-infra/errors/logger";
import { emailQueuePayloadSchema, pgmqName } from "@playa-os/queue";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { getCampBranding } from "../config/camp";
import { type ReceivedEmail, ReceivingError } from "../email/receiving/types";

interface ConfiguredReplyContext {
  orgId: string;
  inboundDomain: string;
  forwardingIntegrationId: string;
  email: ReceivedEmail;
}

const receivedSchema = z.object({
  type: z.literal("email.received"),
  data: z.object({
    email_id: z.string().min(1).max(256),
    from: z.string().min(1).max(1000),
    to: z.array(z.string().email()).min(1).max(50),
    subject: z.string().max(2000),
  }),
});
const contentSchema = z.object({
  id: z.string().uuid(),
  text: z.string().nullable().optional(),
  html: z.string().nullable().optional(),
});
const REPLY_ADDRESS = /^reply-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})@([^@]+)$/i;
const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c] ?? c,
  );

/** Only call after verifying the Resend signature. Never use recipient IDs as tenant authority. */
export async function receiveApplicationReply(
  payload: unknown,
  hostname: string,
  configured?: ConfiguredReplyContext,
): Promise<Response> {
  const parsed = receivedSchema.safeParse(payload);
  if (!parsed.success) return Response.json({ error: "Invalid received email" }, { status: 400 });
  const event = parsed.data;
  if (!configured && !z.string().uuid().safeParse(event.data.email_id).success)
    return Response.json({ error: "Invalid received email" }, { status: 400 });
  const branding = getCampBranding();
  const domain = (configured?.inboundDomain ?? branding.inboundDomain).toLowerCase();
  const provider = configured?.email.provider ?? "resend";
  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN;
  const suffix = baseDomain ? `.${baseDomain.toLowerCase()}` : "";
  const host = hostname.toLowerCase();
  const slug = suffix && host.endsWith(suffix) ? host.slice(0, -suffix.length) : "";
  if (!domain || (!configured && (!slug || slug.includes(".")))) {
    return Response.json({ error: "Inbound routing not configured" }, { status: 503 });
  }
  // Accept one bare mailbox or display-name mailbox, never multiple/header-injected addresses.
  const mailbox = /^(?:[^<>\r\n]*<([^<>\r\n]+)>|([^<>\r\n]+))$/.exec(event.data.from.trim());
  const sender = z
    .string()
    .email()
    .safeParse((mailbox?.[1] ?? mailbox?.[2] ?? "").trim());
  if (!sender.success) return Response.json({ error: "Invalid sender address" }, { status: 400 });
  const senderRoute = REPLY_ADDRESS.exec(sender.data);
  if (senderRoute?.[2]?.toLowerCase() === domain) {
    return Response.json({ error: "Sender cannot be an application reply route" }, { status: 400 });
  }
  const recipients = event.data.to.map((address) => REPLY_ADDRESS.exec(address));
  const matches = recipients.filter((match) => match?.[2]?.toLowerCase() === domain);
  // Ambiguous multi-application messages must not leak one conversation into another.
  const applicationIds = new Set(matches.map((match) => match?.[1]?.toLowerCase()));
  const applicationId = matches[0]?.[1]?.toLowerCase();
  if (!applicationId || applicationIds.size !== 1) {
    return Response.json({ error: "Invalid reply address" }, { status: 400 });
  }
  const apiKey = (process.env.RESEND_APPLICATION_REPLIES_API_KEY ?? process.env.RESEND_API_KEY)?.trim();
  if (!configured && !apiKey) return Response.json({ error: "Receiving API not configured" }, { status: 503 });

  try {
    const org = configured
      ? { id: configured.orgId }
      : await dbAdmin.query.organizations.findFirst({
          where: eq(organizations.slug, slug),
          columns: { id: true, settings: true },
        });
    if (!org) return Response.json({ error: "Application not found" }, { status: 404 });
    if (
      !configured &&
      "settings" in org &&
      org.settings &&
      typeof org.settings === "object" &&
      Object.hasOwn(org.settings, "emailReceiving")
    ) {
      return Response.json({ error: "Use the configured receiving endpoint" }, { status: 503 });
    }
    const orgId = org.id;
    const result = await dbAdmin.transaction(async (tx) => {
      const eventId = configured ? `received:${orgId}:${event.data.email_id}` : `received:${event.data.email_id}`;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${eventId}, 0))`);
      const existing = await tx.query.webhookLogs.findFirst({
        where: and(
          eq(webhookLogs.orgId, orgId),
          eq(webhookLogs.provider, provider),
          eq(webhookLogs.providerEventId, eventId),
        ),
        columns: { orgId: true, processingStatus: true },
      });
      if (existing) {
        if (existing.orgId !== orgId) return "missing";
        if (existing.processingStatus === "processed") return "duplicate";
        throw new Error("Unexpected incomplete inbound receipt; reconcile before replay");
      }
      let application = await tx.query.applications.findFirst({
        where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
        columns: { id: true, assignedInterviewerId: true },
      });
      if (!application) {
        const mapping = await tx.query.migrationIdMap.findFirst({
          where: and(
            eq(migrationIdMap.orgId, orgId),
            eq(migrationIdMap.sourceTable, "applications"),
            eq(migrationIdMap.sourceUuid, applicationId),
          ),
          columns: { targetId: true },
        });
        if (mapping)
          application = await tx.query.applications.findFirst({
            where: and(eq(applications.id, mapping.targetId), eq(applications.orgId, orgId)),
            columns: { id: true, assignedInterviewerId: true },
          });
      }
      if (!application) return "missing";
      const importedMessage =
        provider === "resend"
          ? await tx.query.applicationMessages.findFirst({
              where: and(
                eq(applicationMessages.orgId, orgId),
                eq(applicationMessages.applicationId, application.id),
                eq(applicationMessages.resendId, event.data.email_id),
              ),
              columns: { id: true },
            })
          : null;
      // Imported conversations can predate target receipts; never replay their forwarding blindly.
      if (importedMessage) return "duplicate";
      let body: string;
      if (configured) body = configured.email.loadBody ? await configured.email.loadBody() : configured.email.body;
      else {
        const response = await fetch(`https://api.resend.com/emails/receiving/${event.data.email_id}`, {
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) throw new Error("Receiving API unavailable");
        const content = contentSchema.parse(await response.json());
        if (content.id !== event.data.email_id) throw new Error("Received email identity mismatch");
        body = content.text || content.html || "(No message body)";
      }
      const interviewer = application.assignedInterviewerId
        ? await tx.query.profiles.findFirst({
            where: and(eq(profiles.id, application.assignedInterviewerId), eq(profiles.orgId, orgId)),
            columns: { id: true, email: true },
          })
        : null;
      const messageId = crypto.randomUUID();
      await tx.insert(applicationMessages).values({
        id: messageId,
        orgId,
        applicationId: application.id,
        direction: "inbound",
        fromEmail: event.data.from,
        toEmail: `reply-${applicationId}@${domain}`,
        subject: event.data.subject,
        body,
        resendId: provider === "resend" ? event.data.email_id : null,
      });
      if (interviewer?.email && !configured) {
        const forward = emailQueuePayloadSchema.parse({
          type: "email",
          orgId,
          to: interviewer.email,
          from: branding.emailFrom,
          subject: `Applicant reply: ${event.data.subject}`,
          emailType: "interview_reply_forward",
          html: `<p>Applicant reply from ${escapeHtml(event.data.from)}</p><pre>${escapeHtml(body)}</pre>`,
          replyTo: sender.data,
          retryCount: 0,
          idempotencyKey: `application-reply/${event.data.email_id}`,
          sendBefore: new Date(Date.now() + 23 * 60 * 60 * 1000).toISOString(),
        });
        await tx.execute(sql`select public.pgmq_send(${pgmqName("email")}, ${JSON.stringify(forward)}::jsonb)`);
      }
      await tx.insert(webhookLogs).values({
        provider,
        providerEventId: eventId,
        eventType: configured ? "application.reply.received" : event.type,
        orgId,
        payload: configured
          ? {
              replyDelivery: {
                messageId,
                interviewerId: interviewer?.id ?? null,
                integrationId: configured.forwardingIntegrationId,
                provider: null,
                senderFingerprint: null,
                retryMode: null,
                status: interviewer?.email ? "pending" : "none",
                attempts: 0,
                sendBefore: new Date(Date.now() + 23 * 60 * 60 * 1000).toISOString(),
              },
            }
          : event,
        processingStatus: "processed",
        processedAt: new Date().toISOString(),
      });
      return "processed";
    });
    if (result === "missing") return Response.json({ error: "Application not found" }, { status: 404 });
    return Response.json({ received: true, duplicate: result === "duplicate" });
  } catch (error) {
    // Never log bodies, recipient addresses, API responses or credentials.
    logWarning("Inbound application reply could not be committed", { action: "webhook:resend:reply" });
    return Response.json(
      { error: "Reply processing unavailable" },
      { status: error instanceof ReceivingError ? error.status : 503 },
    );
  }
}

/** Provider routes authenticate and normalize before entering the shared tenant-scoped workflow. */
export function receiveConfiguredApplicationReply(
  email: ReceivedEmail,
  context: { orgId: string; hostname: string; inboundDomain: string; forwardingIntegrationId: string },
) {
  return receiveApplicationReply(
    {
      type: "email.received",
      data: { email_id: email.messageId, from: email.from, to: email.recipients, subject: email.subject },
    },
    context.hostname,
    { ...context, email },
  );
}
