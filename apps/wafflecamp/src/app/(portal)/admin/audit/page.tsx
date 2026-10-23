import { redirect } from "next/navigation";

import { Mail, Webhook } from "lucide-react";
import type { Metadata } from "next";

import { AuditTimeline } from "@/components/admin/audit-timeline";
import { PageHeader } from "@/components/page-header";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

export const metadata: Metadata = {
  title: "Audit Log | Admin",
  description: "View system events and activity timeline",
};

export default async function AuditPage() {
  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }

  // Audit reads through the facade (PLA-1189): the last 100 emails and webhooks.
  const playaos = getPlayaos(memberToken);
  const [emailLogs, webhookLogs] = await Promise.all([
    playaos.audit.listEmailLogs({ limit: 100 }),
    playaos.audit.listWebhookLogs({ limit: 100 }),
  ]);

  // Stats
  const emailCount = emailLogs.length;
  const webhookCount = webhookLogs.length;
  const failedWebhooks = webhookLogs.filter((w) => w.processing_status === "failed").length;

  return (
    <div className="space-y-6">
      <PageHeader title="Audit Log" subtitle="View system events, webhooks, and email activity" />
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
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Activity Timeline</h2>
          <AuditTimeline emailLogs={emailLogs} webhookLogs={webhookLogs} />
        </div>
      </div>
    </div>
  );
}
