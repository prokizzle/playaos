import Link from "next/link";

import { eq } from "drizzle-orm";
import { ArrowLeft, BarChart3, Eye, MousePointer, Send } from "lucide-react";

import { SectionCard } from "@/components/ui/section-card";
import { db } from "@/lib/drizzle";
import { emailBroadcastStats, emailBroadcasts, profiles } from "@/lib/drizzle/schema/schema";

export default async function EmailHistoryPage() {
  const year = new Date().getFullYear();

  // Use the stats view for aggregated data
  const broadcasts = await db.select().from(emailBroadcastStats);

  // Get sender names separately
  const broadcastDetails = await db
    .select({ id: emailBroadcasts.id, senderName: profiles.name })
    .from(emailBroadcasts)
    .leftJoin(profiles, eq(emailBroadcasts.sentBy, profiles.id))
    .where(eq(emailBroadcasts.year, year));

  const senderMap = new Map(broadcastDetails.map((b) => [b.id, b.senderName]));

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
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{broadcasts.length}</div>
            <div className="text-base-content/60 text-sm">Total Campaigns</div>
          </div>
        </div>
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{broadcasts.reduce((sum, b) => sum + (b.recipientCount || 0), 0)}</div>
            <div className="text-base-content/60 text-sm">Total Sent</div>
          </div>
        </div>
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{broadcasts.reduce((sum, b) => sum + (b.opened || 0), 0)}</div>
            <div className="text-base-content/60 text-sm">Total Opens</div>
          </div>
        </div>
        <div className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{broadcasts.reduce((sum, b) => sum + (b.clicked || 0), 0)}</div>
            <div className="text-base-content/60 text-sm">Total Clicks</div>
          </div>
        </div>
      </div>

      {/* Broadcasts Table */}
      <SectionCard noPadding>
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
              {broadcasts.map((b) => (
                <tr key={b.id ?? crypto.randomUUID()}>
                  <td className="max-w-xs truncate font-medium">{b.subject}</td>
                  <td className="text-sm">{(b.id && senderMap.get(b.id)) || "Unknown"}</td>
                  <td>
                    <span className="badge badge-ghost">{b.recipientCount || 0}</span>
                  </td>
                  <td>
                    <span className="badge badge-info badge-outline">{b.opened || 0}</span>
                  </td>
                  <td>
                    <span className="badge badge-success badge-outline">{b.clicked || 0}</span>
                  </td>
                  <td className="text-sm">
                    <div className="flex flex-col">
                      <span>{b.openRate || 0}% open</span>
                      <span className="text-base-content/60 text-xs">{b.clickRate || 0}% click</span>
                    </div>
                  </td>
                  <td className="text-base-content/60 text-sm">
                    {b.sentAt ? new Date(b.sentAt).toLocaleDateString() : "Draft"}
                  </td>
                </tr>
              ))}
              {broadcasts.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-base-content/60">
                    No broadcasts sent yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
