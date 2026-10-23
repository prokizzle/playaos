import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { createServiceClient } from "@/lib/supabase/server";

import { adminRankWebhookCandidates, matchFailedWebhook, retryAllFailed, retryWebhook } from "./actions";
import { QueueStatusPanel } from "./QueueStatusPanel";
import { WebhookLogsTable } from "./WebhookLogsTable";

export const metadata: Metadata = {
  title: "Webhook Logs | Admin",
  description: "View and retry failed webhook events",
};

export default async function WebhooksPage() {
  const playaos = globalBackend() === "playaos";
  const {
    logs: allLogs,
    queueStatusRows,
    queueStatusError,
  } = await (async () => {
    if (playaos) {
      const page = await (await requirePlayaosAdmin()).webhooks.page();
      return { logs: page.logs, queueStatusRows: page.queueStatus, queueStatusError: null };
    }
    const admin = createServiceClient();
    const { data: logs, error: logsError } = await admin
      .from("webhook_logs")
      .select("id, provider, event_type, processing_status, error_message, created_at, processed_at, payload")
      .order("created_at", { ascending: false })
      .limit(200);
    const { data: queueStatusRows, error: queueStatusError } = await admin.rpc("givebutter_queue_status");
    if (logsError) throw new Error(`Failed to load webhook logs: ${logsError.message}`);
    return { logs: logs ?? [], queueStatusRows, queueStatusError };
  })();
  const failedCount = allLogs.filter((l) => l.processing_status === "failed" && l.provider === "givebutter").length;

  return (
    <div className="space-y-6">
      <PageHeader title="Webhook Logs" subtitle="View incoming webhook events and retry failed ones" />

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{allLogs.length}</div>
            <div className="text-base-content/60 text-sm">Total (last 200)</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-success">
              {allLogs.filter((l) => l.processing_status === "processed").length}
            </div>
            <div className="text-base-content/60 text-sm">Processed</div>
          </div>
        </div>
        <div className={`card shadow ${failedCount > 0 ? "border border-error/30 bg-error/10" : "bg-base-100"}`}>
          <div className="card-body p-4">
            <div className={`font-bold text-2xl ${failedCount > 0 ? "text-error" : ""}`}>{failedCount}</div>
            <div className="text-base-content/60 text-sm">Failed</div>
          </div>
        </div>
      </div>

      <QueueStatusPanel rows={queueStatusRows ?? []} error={queueStatusError?.message ?? null} />

      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="font-semibold text-lg">All Events</h2>
        </div>
        <div className="card-body">
          <WebhookLogsTable
            logs={allLogs}
            retryQueued={playaos}
            failedCount={failedCount}
            actions={{
              retryWebhook,
              retryAllFailed,
              matchFailedWebhook,
              rankCandidates: adminRankWebhookCandidates,
            }}
          />
        </div>
      </div>
    </div>
  );
}
