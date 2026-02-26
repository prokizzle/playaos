import { History, Mail, Webhook } from "lucide-react";
import type { Metadata } from "next";

import { AuditTimeline } from "@/components/admin/audit-timeline";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Audit Log | Admin",
  description: "View system events and activity timeline",
};

export default async function AuditPage() {
  const supabase = await createClient();

  // Fetch recent email logs
  const { data: emailLogs } = await supabase
    .from("email_logs")
    .select(`
      id,
      email_type,
      subject,
      sent_at,
      opened_at,
      clicked_at,
      user:profiles!email_logs_user_id_fkey(name)
    `)
    .order("sent_at", { ascending: false })
    .limit(100);

  // Fetch recent webhook logs
  const { data: webhookLogs } = await supabase
    .from("webhook_logs")
    .select("id, provider, event_type, processing_status, error_message, created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  // Stats
  const emailCount = emailLogs?.length ?? 0;
  const webhookCount = webhookLogs?.length ?? 0;
  const failedWebhooks = webhookLogs?.filter((w) => w.processing_status === "failed").length ?? 0;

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
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Activity Timeline</h2>
          <AuditTimeline
            emailLogs={
              emailLogs?.map((e) => ({
                ...e,
                user: e.user as { name: string } | null,
              })) ?? []
            }
            webhookLogs={webhookLogs ?? []}
          />
        </div>
      </div>
    </div>
  );
}
