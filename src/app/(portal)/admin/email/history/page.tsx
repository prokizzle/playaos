import Link from "next/link";

import { ArrowLeft, BarChart3, Eye, MousePointer, Send } from "lucide-react";

import { createServiceClient } from "@/lib/supabase/server";

export default async function EmailHistoryPage() {
  const supabase = createServiceClient();
  const year = new Date().getFullYear();

  // Use the stats view for aggregated data
  const { data: broadcasts } = await supabase.from("email_broadcast_stats").select("*");

  // Get sender names separately
  const { data: broadcastDetails } = await supabase
    .from("email_broadcasts")
    .select(`
      id,
      sent_by_profile:profiles!email_broadcasts_sent_by_fkey(name)
    `)
    .eq("year", year);

  const senderMap = new Map(
    broadcastDetails?.map((b) => [b.id, (b.sent_by_profile as { name: string } | null)?.name]) || [],
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/email" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="font-bold text-2xl">Email Broadcast History</h1>
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{broadcasts?.length || 0}</div>
            <div className="text-base-content/60 text-sm">Total Campaigns</div>
          </div>
        </div>
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">
              {broadcasts?.reduce((sum, b) => sum + (b.recipient_count || 0), 0) || 0}
            </div>
            <div className="text-base-content/60 text-sm">Total Sent</div>
          </div>
        </div>
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{broadcasts?.reduce((sum, b) => sum + (b.opened || 0), 0) || 0}</div>
            <div className="text-base-content/60 text-sm">Total Opens</div>
          </div>
        </div>
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{broadcasts?.reduce((sum, b) => sum + (b.clicked || 0), 0) || 0}</div>
            <div className="text-base-content/60 text-sm">Total Clicks</div>
          </div>
        </div>
      </div>

      {/* Broadcasts Table */}
      <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Sent By</th>
                <th>
                  <span className="flex items-center gap-1">
                    <Send className="h-3 w-3" /> Sent
                  </span>
                </th>
                <th>
                  <span className="flex items-center gap-1">
                    <Eye className="h-3 w-3" /> Opens
                  </span>
                </th>
                <th>
                  <span className="flex items-center gap-1">
                    <MousePointer className="h-3 w-3" /> Clicks
                  </span>
                </th>
                <th>
                  <span className="flex items-center gap-1">
                    <BarChart3 className="h-3 w-3" /> Rates
                  </span>
                </th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {broadcasts?.map((b) => (
                <tr key={b.id ?? crypto.randomUUID()}>
                  <td className="max-w-xs truncate font-medium">{b.subject}</td>
                  <td className="text-sm">{(b.id && senderMap.get(b.id)) || "Unknown"}</td>
                  <td>
                    <span className="badge badge-ghost">{b.recipient_count || 0}</span>
                  </td>
                  <td>
                    <span className="badge badge-info badge-outline">{b.opened || 0}</span>
                  </td>
                  <td>
                    <span className="badge badge-success badge-outline">{b.clicked || 0}</span>
                  </td>
                  <td className="text-sm">
                    <div className="flex flex-col">
                      <span>{b.open_rate || 0}% open</span>
                      <span className="text-base-content/60 text-xs">{b.click_rate || 0}% click</span>
                    </div>
                  </td>
                  <td className="text-base-content/60 text-sm">
                    {b.sent_at ? new Date(b.sent_at).toLocaleDateString() : "Draft"}
                  </td>
                </tr>
              ))}
              {(!broadcasts || broadcasts.length === 0) && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-base-content/60">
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
