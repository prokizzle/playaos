import { dbAdmin } from "@playa-os/db/client";
import { applicationAuditLogs, applicationMessages, applications, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, desc, eq, inArray } from "drizzle-orm";

import { getDefaultEmailFrom } from "../contracts/emails";
import { sendEmail } from "../email/client";
import { fetchEmailBaseContent } from "../email/email-content";
import { getOrgApplicationReplyAddress } from "../email/reply-routing";
import { ApplicationMessage } from "../email/templates/application-message";
import { assertEventWritable } from "../org/event-writable";

export class ApplicationMessagingError extends Error {
  constructor(
    public code: "not_found" | "validation" | "unavailable",
    message: string,
  ) {
    super(message);
  }
}

export interface ApplicationActivityItem {
  id: string;
  type: "audit" | "message";
  timestamp: string;
  action?: string;
  details?: Record<string, unknown>;
  direction?: "inbound" | "outbound";
  subject?: string;
  body?: string;
  fromEmail?: string;
  actorName?: string;
}

async function requireApplication(orgId: string, applicationId: string) {
  const application = await dbAdmin.query.applications.findFirst({
    columns: { id: true, userId: true, eventId: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
  });
  if (!application) throw new ApplicationMessagingError("not_found", "Application not found");
  return application;
}

/** Caller must authorize an active camp administrator before entering this shared operation. */
export async function sendApplicationMessageForOrg(input: {
  orgId: string;
  applicationId: string;
  actorProfileId: string;
  subject: string;
  body: string;
}): Promise<{ success: true }> {
  const { orgId, applicationId, actorProfileId, subject, body } = input;
  const application = await requireApplication(orgId, applicationId);
  // Archived events are read-only (ADR-132). The email is an external side effect, so the refusal
  // is this pre-send check, not a transaction: none is held across the provider call, since that
  // would tie connection-pool use and archive latency to the provider's timeouts. A send that lands
  // as an archive commits is accepted (playa-0i3qp.11.2.59). Once the email is accepted, the message
  // row below is the audit of a delivered message and is written even if an archive landed in between
  // (applications/archived-event-writers.test.ts).
  await assertEventWritable(dbAdmin, orgId, application.eventId ?? null);
  const profile = await dbAdmin.query.profiles.findFirst({
    columns: { name: true, email: true },
    where: and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)),
  });
  if (!profile?.email) throw new ApplicationMessagingError("validation", "Applicant email not found");
  const replyTo = await getOrgApplicationReplyAddress(orgId, applicationId);
  if (!replyTo) throw new ApplicationMessagingError("unavailable", "Application reply domain is not configured");
  const result = await sendEmail({
    orgId,
    memberId: application.userId,
    to: profile.email,
    subject,
    emailType: "application_message",
    replyTo,
    templateVariables: { applicantName: profile.name || "Applicant", subject, body },
    react: ApplicationMessage({
      applicantName: profile.name || "Applicant",
      subject,
      body,
      baseContent: await fetchEmailBaseContent("published", orgId),
    }),
  });
  if (!result.success) throw new ApplicationMessagingError("unavailable", result.error || "Failed to send email");

  // Delivery has already been accepted. Report persistence failures without inviting a duplicate send.
  try {
    await dbAdmin.insert(applicationMessages).values({
      orgId,
      applicationId,
      direction: "outbound",
      fromEmail: process.env.EMAIL_FROM || getDefaultEmailFrom(),
      toEmail: profile.email,
      subject,
      body,
      senderUserId: actorProfileId,
    });
  } catch (error) {
    logError(error, { action: "sendApplicationMessage.message", extra: { orgId, applicationId } });
  }
  try {
    await dbAdmin.insert(applicationAuditLogs).values({
      orgId,
      applicationId,
      actorUserId: actorProfileId,
      action: "message_sent",
      details: { subject },
    });
  } catch (error) {
    logError(error, { action: "sendApplicationMessage.audit", extra: { orgId, applicationId } });
  }
  return { success: true };
}

export async function getApplicationActivityForOrg(
  orgId: string,
  applicationId: string,
): Promise<ApplicationActivityItem[]> {
  await requireApplication(orgId, applicationId);
  const [audit, messages] = await Promise.all([
    dbAdmin
      .select()
      .from(applicationAuditLogs)
      .where(and(eq(applicationAuditLogs.applicationId, applicationId), eq(applicationAuditLogs.orgId, orgId)))
      .orderBy(desc(applicationAuditLogs.createdAt)),
    dbAdmin
      .select()
      .from(applicationMessages)
      .where(and(eq(applicationMessages.applicationId, applicationId), eq(applicationMessages.orgId, orgId)))
      .orderBy(desc(applicationMessages.sentAt)),
  ]);
  const ids = [
    ...new Set(
      [...audit.map((row) => row.actorUserId), ...messages.map((row) => row.senderUserId)].filter(
        (id): id is string => id !== null,
      ),
    ),
  ];
  const actors = ids.length
    ? await dbAdmin
        .select({ id: profiles.id, name: profiles.name })
        .from(profiles)
        .where(and(inArray(profiles.id, ids), eq(profiles.orgId, orgId)))
    : [];
  const names = new Map(actors.map((row) => [row.id, row.name || "Unknown"]));
  const fallbackTime = new Date().toISOString();
  const items: ApplicationActivityItem[] = [
    ...audit.map(
      (row): ApplicationActivityItem => ({
        id: row.id,
        type: "audit",
        timestamp: row.createdAt ?? fallbackTime,
        action: row.action,
        details:
          row.details && typeof row.details === "object" && !Array.isArray(row.details)
            ? (row.details as Record<string, unknown>)
            : undefined,
        actorName: row.actorUserId ? names.get(row.actorUserId) || "Unknown" : "System",
      }),
    ),
    ...messages.map(
      (row): ApplicationActivityItem => ({
        id: row.id,
        type: "message",
        timestamp: row.sentAt ?? fallbackTime,
        direction: row.direction === "inbound" ? "inbound" : "outbound",
        subject: row.subject,
        body: row.body,
        fromEmail: row.fromEmail,
        actorName: row.senderUserId ? names.get(row.senderUserId) || row.fromEmail : row.fromEmail,
      }),
    ),
  ];
  return items.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
}
