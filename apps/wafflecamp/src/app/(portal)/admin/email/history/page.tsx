import Link from "next/link";

import { ArrowLeft, Send } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

const PREPARATION_LABELS: Record<string, string> = {
  queued: "Queued",
  preparing: "Preparing audience",
  ready: "Ready to send",
  send_pending: "Awaiting confirmation",
  uncertain: "Needs confirmation",
  failed: "Preparation failed",
};

export default async function EmailHistoryPage() {
  const { broadcasts, senderMap } = await (await requirePlayaosAdmin()).communications.getHistory();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/email" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <PageHeader title="Email Broadcast History" />
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-2">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{broadcasts?.length || 0}</div>
            <div className="text-base-content/60 text-sm">Total Campaigns</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">
              {broadcasts?.reduce((sum, b) => sum + (b.sent_at ? b.recipient_count || 0 : 0), 0) || 0}
            </div>
            <div className="text-base-content/60 text-sm">Total Sent</div>
          </div>
        </div>
      </div>

      {/* Broadcasts Table */}
      <div className="card bg-base-100 shadow">
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Subject</th>
                <th className="hidden sm:table-cell">Sent By</th>
                <th>
                  <span className="flex items-center gap-1">
                    <Send className="h-3 w-3" /> Recipients
                  </span>
                </th>
                <th className="hidden sm:table-cell">Date</th>
              </tr>
            </thead>
            <tbody>
              {broadcasts?.map((b) => (
                <tr key={b.id ?? crypto.randomUUID()}>
                  <td className="max-w-xs font-medium">
                    <div className="truncate">{b.subject}</div>
                    {!b.sent_at && b.preparation_status && (
                      <div className="text-base-content/60 text-xs sm:hidden">
                        {PREPARATION_LABELS[b.preparation_status] ?? "Draft"}
                      </div>
                    )}
                    <div className="text-base-content/50 text-xs sm:hidden">
                      {(b.id && senderMap.get(b.id)) || "Unknown"}
                    </div>
                  </td>
                  <td className="hidden text-sm sm:table-cell">{(b.id && senderMap.get(b.id)) || "Unknown"}</td>
                  <td>
                    <span className="badge badge-ghost">{b.recipient_count || 0}</span>
                  </td>
                  <td className="hidden text-base-content/60 text-sm sm:table-cell">
                    {b.sent_at
                      ? new Date(b.sent_at).toLocaleDateString()
                      : (PREPARATION_LABELS[b.preparation_status ?? ""] ?? "Draft")}
                  </td>
                </tr>
              ))}
              {(!broadcasts || broadcasts.length === 0) && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-base-content/60">
                    No broadcasts sent yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
