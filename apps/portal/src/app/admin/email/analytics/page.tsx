import Link from "next/link";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { ArrowLeft } from "lucide-react";

import { DeliveryFilters } from "../delivery/delivery-filters";
import { getEmailDeliveryStats, getRecentSuppressions } from "./delivery-stats";

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

interface SearchParams {
  from?: string;
  to?: string;
}

export default async function AnalyticsPage(props: { searchParams: Promise<SearchParams> }) {
  const { orgId } = await requireAdminContext();
  const { from, to } = await props.searchParams;

  const [stats, suppressions] = await Promise.all([
    getEmailDeliveryStats(orgId, { from, to }),
    getRecentSuppressions(orgId, 20),
  ]);

  const bounceSeverity = stats.bounceRate > 0.05 ? "critical" : stats.bounceRate > 0.02 ? "warning" : "ok";

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/email" className="btn btn-ghost btn-sm" aria-label="Back to email">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
        <h1 className="font-bold text-2xl">Email Delivery Analytics</h1>
      </div>

      <DeliveryFilters showSearch={false} />

      {bounceSeverity !== "ok" && (
        <div className={`alert ${bounceSeverity === "critical" ? "alert-error" : "alert-warning"}`} role="alert">
          <span>
            Bounce rate is {pct(stats.bounceRate)} — {bounceSeverity === "critical" ? "above" : "approaching"} the AWS
            SES reputation limit ({bounceSeverity === "critical" ? "5%" : "2%"}). Review recent bounces below.
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{stats.total}</div>
            <div className="text-base-content/60 text-sm">Total Sent</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{pct(stats.deliveryRate)}</div>
            <div className="text-base-content/60 text-sm">Delivered</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{pct(stats.bounceRate)}</div>
            <div className="text-base-content/60 text-sm">Bounced</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{pct(stats.complaintRate)}</div>
            <div className="text-base-content/60 text-sm">Complaints</div>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Email type</th>
              <th className="text-right">Sent</th>
              <th className="text-right">Delivered</th>
              <th className="text-right">Delivered %</th>
              <th className="text-right">Bounced</th>
              <th className="text-right">Complaints</th>
            </tr>
          </thead>
          <tbody>
            {stats.byType.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-base-content/60">
                  No email activity in this window.
                </td>
              </tr>
            ) : (
              stats.byType.map((t) => (
                <tr key={t.emailType}>
                  <td>{t.emailType}</td>
                  <td className="text-right">{t.sent}</td>
                  <td className="text-right">{t.delivered}</td>
                  <td className="text-right">{pct(t.sent > 0 ? t.delivered / t.sent : 0)}</td>
                  <td className="text-right">{t.bounced}</td>
                  <td className="text-right">{t.complained}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div>
        <h2 className="mb-2 font-semibold text-lg">Recent suppressions</h2>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Address</th>
                <th>Reason</th>
                <th>Suppressed</th>
              </tr>
            </thead>
            <tbody>
              {suppressions.length === 0 ? (
                <tr>
                  <td colSpan={3} className="text-base-content/60">
                    No suppressed addresses.
                  </td>
                </tr>
              ) : (
                suppressions.map((s) => (
                  <tr key={`${s.address}-${s.suppressedAt}`}>
                    <td>{s.address}</td>
                    <td>{s.reason}</td>
                    <td>{new Date(s.suppressedAt).toLocaleDateString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
