import { db } from "@playa-os/db/client";
import { emailLogs, webhookLogs } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { AuditTimeline } from "@playa-os/portal-ui/admin/audit-timeline";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { desc, eq } from "drizzle-orm";
import { History, Mail, Webhook } from "lucide-react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Audit Log | Admin",
  description: "View system events and activity timeline",
};

export default async function AuditPage() {
  // §V.V2 — admin-only route. §V.V1 — both log tables are tenant-scoped, the
  // previous query lacked an orgId WHERE clause and returned cross-tenant rows.
  const { orgId } = await requireAdminContext();

  // Fetch recent email logs
  const emailLogsData = await db.query.emailLogs.findMany({
    where: eq(emailLogs.orgId, orgId),
    orderBy: [desc(emailLogs.sentAt)],
    limit: 100,
    with: {
      profile: {
        columns: { name: true },
      },
    },
  });

  // Fetch recent webhook logs
  const webhookLogsData = await db
    .select({
      id: webhookLogs.id,
      provider: webhookLogs.provider,
      eventType: webhookLogs.eventType,
      processingStatus: webhookLogs.processingStatus,
      errorMessage: webhookLogs.errorMessage,
      createdAt: webhookLogs.createdAt,
    })
    .from(webhookLogs)
    .where(eq(webhookLogs.orgId, orgId))
    .orderBy(desc(webhookLogs.createdAt))
    .limit(100);

  // Stats
  const emailCount = emailLogsData.length;
  const webhookCount = webhookLogsData.length;
  const failedWebhooks = webhookLogsData.filter((w) => w.processingStatus === "failed").length;

  // Map to expected shape for AuditTimeline
  const mappedEmailLogs = emailLogsData.map((e) => ({
    id: e.id,
    email_type: e.emailType,
    subject: e.subject,
    sent_at: e.sentAt,
    opened_at: e.openedAt,
    clicked_at: e.clickedAt,
    user: e.profile as { name: string } | null,
  }));

  const mappedWebhookLogs = webhookLogsData.map((w) => ({
    id: w.id,
    provider: w.provider,
    event_type: w.eventType,
    processing_status: w.processingStatus,
    error_message: w.errorMessage,
    created_at: w.createdAt,
  }));

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <History className="h-6 w-6" />
          Audit Log
        </h1>
        <p className="mt-1 text-base-content/60">View system events, webhooks, and email activity</p>
      </div>

      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="card bg-base-100 shadow">
          <div className="card-body pb-2">
            <h3 className="card-title flex items-center gap-2 font-medium text-sm">
              <Mail className="h-4 w-4 text-primary" />
              Recent Emails
            </h3>
          </div>
          <div className="card-body pt-0">
            <p className="font-bold text-2xl">{emailCount}</p>
            <p className="text-base-content/60 text-xs">Last 100 emails</p>
          </div>
        </div>

        <div className="card bg-base-100 shadow">
          <div className="card-body pb-2">
            <h3 className="card-title flex items-center gap-2 font-medium text-sm">
              <Webhook className="h-4 w-4 text-secondary" />
              Webhooks
            </h3>
          </div>
          <div className="card-body pt-0">
            <p className="font-bold text-2xl">{webhookCount}</p>
            <p className="text-base-content/60 text-xs">Last 100 webhooks</p>
          </div>
        </div>

        <div className="card bg-base-100 shadow">
          <div className="card-body pb-2">
            <h3 className="card-title flex items-center gap-2 font-medium text-sm">
              <Webhook className="h-4 w-4 text-error" />
              Failed Webhooks
            </h3>
          </div>
          <div className="card-body pt-0">
            <p className="font-bold text-2xl text-error">{failedWebhooks}</p>
            <p className="text-base-content/60 text-xs">Require attention</p>
          </div>
        </div>
      </div>

      {/* Timeline */}
      <SectionCard title="Activity Timeline" noPadding>
        <div className="p-6">
          <AuditTimeline emailLogs={mappedEmailLogs} webhookLogs={mappedWebhookLogs} />
        </div>
      </SectionCard>
    </div>
  );
}
