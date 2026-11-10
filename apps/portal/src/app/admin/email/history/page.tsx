import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { emailBroadcastStats, emailBroadcasts, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { broadcastScopeCondition } from "@playa-os/portal-data/email/broadcast-scope";
import { Button, Card } from "@playaos/ui-kit";
import { and, eq, inArray } from "drizzle-orm";
import { ArrowLeft, BarChart3, Eye, MousePointer, Send } from "lucide-react";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { getRequestEventScope } from "@/lib/request-event-scope";

const PREPARATION_LABELS: Record<string, string> = {
  queued: "Queued",
  preparing: "Preparing audience",
  ready: "Ready to send",
  send_pending: "Awaiting confirmation",
  uncertain: "Needs confirmation",
  failed: "Preparation failed",
};

export default async function EmailHistoryPage() {
  // V2: admin entry-gate (was no auth at all — emailBroadcastStats + sender
  // names are admin-only data; previously any signed-in user could view).
  const { orgId, profileId, role } = await requireAdminContext();

  // ADR-132: the selected event's broadcasts (plus the year's camp-wide ones), or the annual
  // year's; never the server clock.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Button asChild variant="ghost" size="sm">
            <Link href="/admin/email" aria-label="Back to email">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
          <h1 className="font-bold text-2xl">Email Broadcast History</h1>
        </div>
        <AdminScopeUnavailable scope={scope} action="/admin/email/history" feature="broadcast history" />
      </div>
    );
  }
  const audienceScope = scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };

  // V1: scope broadcasts query + JOIN to orgId. Get this org's broadcast
  // ids first so the stats view query is bounded SQL-side (instead of
  // loading every org's stats and post-filtering).
  const broadcastDetails = await dbAdmin
    .select({ id: emailBroadcasts.id, senderName: profiles.name, preparationStatus: emailBroadcasts.preparationStatus })
    .from(emailBroadcasts)
    .leftJoin(profiles, and(eq(emailBroadcasts.sentBy, profiles.id), eq(profiles.orgId, orgId)))
    .where(and(eq(emailBroadcasts.orgId, orgId), broadcastScopeCondition(audienceScope)));

  const preparationMap = new Map(broadcastDetails.map((b) => [b.id, b.preparationStatus]));
  const senderMap = new Map(broadcastDetails.map((b) => [b.id, b.senderName]));
  const broadcastIds = broadcastDetails.map((b) => b.id);

  // emailBroadcastStats view doesn't yet expose org_id (follow-up
  // migration). Bound by the id set we just computed so we never load
  // other orgs' stats rows over the wire.
  const visibleBroadcasts =
    broadcastIds.length > 0
      ? await dbAdmin.select().from(emailBroadcastStats).where(inArray(emailBroadcastStats.id, broadcastIds))
      : [];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/email" aria-label="Back to email">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
        <h1 className="font-bold text-2xl">Email Broadcast History</h1>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{visibleBroadcasts.length}</div>
            <div className="text-base-content/60 text-sm">Total Campaigns</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">
              {visibleBroadcasts.reduce((sum, b) => sum + (b.sentAt ? b.recipientCount || 0 : 0), 0)}
            </div>
            <div className="text-base-content/60 text-sm">Total Sent</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{visibleBroadcasts.reduce((sum, b) => sum + (b.opened || 0), 0)}</div>
            <div className="text-base-content/60 text-sm">Total Opens</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{visibleBroadcasts.reduce((sum, b) => sum + (b.clicked || 0), 0)}</div>
            <div className="text-base-content/60 text-sm">Total Clicks</div>
          </div>
        </div>
      </div>

      <Card noPadding>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Subject</th>
                <th className="hidden md:table-cell">Sent By</th>
                <th className="hidden sm:table-cell">
                  <span className="flex items-center gap-1">
                    <Send className="h-3 w-3" aria-hidden="true" /> Sent
                  </span>
                </th>
                <th className="hidden sm:table-cell">
                  <span className="flex items-center gap-1">
                    <Eye className="h-3 w-3" aria-hidden="true" /> Opens
                  </span>
                </th>
                <th className="hidden sm:table-cell">
                  <span className="flex items-center gap-1">
                    <MousePointer className="h-3 w-3" aria-hidden="true" /> Clicks
                  </span>
                </th>
                <th>
                  <span className="flex items-center gap-1">
                    <BarChart3 className="h-3 w-3" aria-hidden="true" /> Rates
                  </span>
                </th>
                <th className="hidden lg:table-cell">Date</th>
              </tr>
            </thead>
            <tbody>
              {visibleBroadcasts.map((b) => (
                <tr key={b.id ?? ""}>
                  <td className="max-w-xs truncate font-medium">
                    <span className="block truncate">{b.subject}</span>
                    {!b.sentAt && b.id && preparationMap.get(b.id) && (
                      <span className="block text-base-content/60 text-xs lg:hidden">
                        {PREPARATION_LABELS[preparationMap.get(b.id) ?? ""] ?? "Draft"}
                      </span>
                    )}
                  </td>
                  <td className="hidden text-sm md:table-cell">{(b.id && senderMap.get(b.id)) || "Unknown"}</td>
                  <td className="hidden sm:table-cell">
                    <span className="badge badge-ghost">{b.recipientCount || 0}</span>
                  </td>
                  <td className="hidden sm:table-cell">
                    <span className="badge badge-info badge-outline">{b.opened || 0}</span>
                  </td>
                  <td className="hidden sm:table-cell">
                    <span className="badge badge-success badge-outline">{b.clicked || 0}</span>
                  </td>
                  <td className="text-sm">
                    <div className="flex flex-col">
                      <span>{b.openRate || 0}% open</span>
                      <span className="text-base-content/60 text-xs">{b.clickRate || 0}% click</span>
                    </div>
                  </td>
                  <td className="hidden text-base-content/60 text-sm lg:table-cell">
                    {b.sentAt
                      ? new Date(b.sentAt).toLocaleDateString()
                      : (PREPARATION_LABELS[preparationMap.get(b.id ?? "") ?? ""] ?? "Draft")}
                  </td>
                </tr>
              ))}
              {visibleBroadcasts.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-base-content/60">
                    No broadcasts sent yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
