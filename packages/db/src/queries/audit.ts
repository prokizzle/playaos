import { and, desc, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { applicationAuditLogs } from "../schema/applications";
import { emailLogs } from "../schema/email";
import { webhookLogs } from "../schema/webhooks-integrations";

type PageFilters = {
  limit?: number;
  offset?: number;
};

/** Application change-history rows (who did what), scoped to org. */
export async function listApplicationAuditLogs(orgId: string, filters: PageFilters & { applicationId?: string } = {}) {
  const conditions: SQL[] = [eq(applicationAuditLogs.orgId, orgId)];
  if (filters.applicationId !== undefined) {
    conditions.push(eq(applicationAuditLogs.applicationId, filters.applicationId));
  }

  return dbAdmin.query.applicationAuditLogs.findMany({
    where: and(...conditions),
    columns: {
      id: true,
      orgId: true,
      applicationId: true,
      actorUserId: true,
      action: true,
      details: true,
      createdAt: true,
    },
    orderBy: [desc(applicationAuditLogs.createdAt), desc(applicationAuditLogs.id)],
    limit: filters.limit,
    offset: filters.offset,
  });
}

export async function getApplicationAuditLogById(id: string, orgId: string) {
  return dbAdmin.query.applicationAuditLogs.findFirst({
    where: and(eq(applicationAuditLogs.id, id), eq(applicationAuditLogs.orgId, orgId)),
    columns: {
      id: true,
      orgId: true,
      applicationId: true,
      actorUserId: true,
      action: true,
      details: true,
      createdAt: true,
    },
  });
}

/** Operational email send log (portal /admin/audit). */
export async function listEmailLogs(orgId: string, filters: PageFilters & { emailType?: string } = {}) {
  const conditions: SQL[] = [eq(emailLogs.orgId, orgId)];
  if (filters.emailType !== undefined) conditions.push(eq(emailLogs.emailType, filters.emailType));

  return dbAdmin.query.emailLogs.findMany({
    where: and(...conditions),
    columns: {
      id: true,
      orgId: true,
      userId: true,
      emailType: true,
      subject: true,
      status: true,
      sentAt: true,
      openedAt: true,
      clickedAt: true,
    },
    // The recipient name for the audit timeline (PLA-1338).
    with: {
      profile: { columns: { name: true } },
    },
    orderBy: [desc(emailLogs.sentAt), desc(emailLogs.id)],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** Operational inbound-webhook log (portal /admin/audit). Payload omitted — it can hold secrets. */
export async function listWebhookLogs(orgId: string, filters: PageFilters & { provider?: string } = {}) {
  const conditions: SQL[] = [eq(webhookLogs.orgId, orgId)];
  if (filters.provider !== undefined) conditions.push(eq(webhookLogs.provider, filters.provider));

  const query = dbAdmin
    .select({
      id: webhookLogs.id,
      orgId: webhookLogs.orgId,
      provider: webhookLogs.provider,
      eventType: webhookLogs.eventType,
      processingStatus: webhookLogs.processingStatus,
      errorMessage: webhookLogs.errorMessage,
      createdAt: webhookLogs.createdAt,
    })
    .from(webhookLogs)
    .where(and(...conditions))
    .orderBy(desc(webhookLogs.createdAt), desc(webhookLogs.id));

  if (filters.limit !== undefined) return query.limit(filters.limit).offset(filters.offset ?? 0);
  return query;
}
