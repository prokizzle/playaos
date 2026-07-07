"use server";

import { dbAdmin } from "@playa-os/db/client";
import { applicationAuditLogs, applicationMessages, applications, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, desc, eq, inArray } from "drizzle-orm";

export async function sendApplicationMessage(applicationId: string, _subject: string, _body: string) {
  const { orgId } = await requireAdminContext();

  const application = await dbAdmin.query.applications.findFirst({
    columns: { id: true, userId: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
  });

  if (!application) {
    return { error: "Application not found" };
  }

  const profile = await dbAdmin.query.profiles.findFirst({
    columns: { name: true, email: true },
    where: and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)),
  });

  if (!profile?.email) {
    return { error: "Applicant email not found" };
  }

  // Custom application messages are handled by a third-party service.
  return { error: "Application messages are handled by a third-party service." };
}

export type ActivityItem = {
  id: string;
  type: "audit" | "message";
  timestamp: string;
  action?: string;
  details?: Record<string, unknown>;
  direction?: "inbound" | "outbound";
  subject?: string;
  body?: string;
  from_email?: string;
  actor_name?: string;
};

export async function getApplicationActivity(applicationId: string): Promise<ActivityItem[]> {
  const { orgId } = await requireAdminContext();

  // Fetch audit logs
  let auditLogs: {
    id: string;
    action: string;
    details: unknown;
    createdAt: string | null;
    actorUserId: string | null;
  }[] = [];
  try {
    auditLogs = await dbAdmin
      .select({
        id: applicationAuditLogs.id,
        action: applicationAuditLogs.action,
        details: applicationAuditLogs.details,
        createdAt: applicationAuditLogs.createdAt,
        actorUserId: applicationAuditLogs.actorUserId,
      })
      .from(applicationAuditLogs)
      .where(and(eq(applicationAuditLogs.applicationId, applicationId), eq(applicationAuditLogs.orgId, orgId)))
      .orderBy(desc(applicationAuditLogs.createdAt));
  } catch (err) {
    logError(err, { action: "getApplicationActivity" });
  }

  // Fetch messages
  let messages: {
    id: string;
    direction: string;
    subject: string;
    body: string;
    fromEmail: string;
    sentAt: string | null;
    senderUserId: string | null;
  }[] = [];
  try {
    messages = await dbAdmin
      .select({
        id: applicationMessages.id,
        direction: applicationMessages.direction,
        subject: applicationMessages.subject,
        body: applicationMessages.body,
        fromEmail: applicationMessages.fromEmail,
        sentAt: applicationMessages.sentAt,
        senderUserId: applicationMessages.senderUserId,
      })
      .from(applicationMessages)
      .where(and(eq(applicationMessages.applicationId, applicationId), eq(applicationMessages.orgId, orgId)))
      .orderBy(desc(applicationMessages.sentAt));
  } catch (err) {
    logError(err, { action: "getApplicationActivity" });
  }

  // Collect all user IDs to fetch profile names
  const userIds = new Set<string>();
  for (const log of auditLogs) {
    if (log.actorUserId) userIds.add(log.actorUserId);
  }
  for (const msg of messages) {
    if (msg.senderUserId) userIds.add(msg.senderUserId);
  }

  // Fetch profile names for all actors
  const profileMap = new Map<string, string>();
  if (userIds.size > 0) {
    const profileRows = await dbAdmin
      .select({ id: profiles.id, name: profiles.name })
      .from(profiles)
      .where(and(inArray(profiles.id, Array.from(userIds)), eq(profiles.orgId, orgId)));

    for (const profile of profileRows) {
      profileMap.set(profile.id, profile.name || "Unknown");
    }
  }

  // Combine and sort by timestamp
  const items: ActivityItem[] = [];

  for (const log of auditLogs) {
    items.push({
      id: log.id,
      type: "audit",
      timestamp: log.createdAt ?? new Date().toISOString(),
      action: log.action,
      details: log.details as Record<string, unknown>,
      actor_name: log.actorUserId ? profileMap.get(log.actorUserId) || "Unknown" : "System",
    });
  }

  for (const msg of messages) {
    items.push({
      id: msg.id,
      type: "message",
      timestamp: msg.sentAt ?? new Date().toISOString(),
      direction: msg.direction as "inbound" | "outbound",
      subject: msg.subject,
      body: msg.body,
      from_email: msg.fromEmail,
      actor_name: msg.senderUserId ? profileMap.get(msg.senderUserId) || msg.fromEmail : msg.fromEmail,
    });
  }

  // Sort by timestamp descending
  items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return items;
}
