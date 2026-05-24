import Link from "next/link";
import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";

import { getQueueMetrics, type QueueMetric } from "./actions";

export default async function QueuesPage() {
  const { role } = await requireOrgContext();

  if (role !== "super_admin") redirect("/admin/dashboard");

  const result = await getQueueMetrics();
  const metrics: QueueMetric[] = result.success && result.data ? result.data : [];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          ← Advanced Settings
        </Link>
        <h1 className="mt-2 font-bold text-2xl">Queue Monitor</h1>
        <p className="mt-1 text-base-content/60 text-sm">Supabase pgmq queue status and dead letter queues.</p>
      </div>

      {!result.success && (
        <div className="alert alert-error">
          <span>Failed to load queue metrics: {result.error}</span>
        </div>
      )}

      {result.success && (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Queue</th>
                <th className="text-right">Depth</th>
                <th className="text-right">DLQ</th>
                <th className="text-right">Oldest (sec)</th>
                <th className="text-right">Total Processed</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map((m) => (
                <tr key={m.name}>
                  <td className="font-medium">{m.displayName}</td>
                  <td className="text-right">{m.queueLength}</td>
                  <td className="text-right">
                    {m.dlqLength > 0 ? (
                      <span className="badge badge-error badge-sm">{m.dlqLength}</span>
                    ) : (
                      <span className="text-base-content/40">0</span>
                    )}
                  </td>
                  <td className="text-right">{m.oldestMsgAgeSec !== null ? m.oldestMsgAgeSec : "—"}</td>
                  <td className="text-right">{m.totalMessages}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {metrics.some((m) => m.dlqLength > 0) && (
        <div className="alert alert-warning">
          <span>Some queues have messages in the dead letter queue. Check the Supabase dashboard for details.</span>
        </div>
      )}
    </div>
  );
}
