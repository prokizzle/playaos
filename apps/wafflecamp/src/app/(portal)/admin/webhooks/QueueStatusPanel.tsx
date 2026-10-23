import type { JSX } from "react";

import type { Database } from "@/types/database";

type GeneratedQueueStatusRow = Database["public"]["Functions"]["givebutter_queue_status"]["Returns"][number];

export interface QueueStatusRow extends Omit<GeneratedQueueStatusRow, "latest_archived_at" | "oldest_enqueued_at"> {
  latest_archived_at: string | null;
  oldest_enqueued_at: string | null;
}

interface QueueStatusPanelProps {
  rows: QueueStatusRow[];
  error?: string | null;
}

const QUEUE_LABELS: Record<string, string> = {
  gb_webhook_replay: "Webhook replay",
  gb_refund_apply: "Refund apply",
  gb_orphan_code_cleanup: "Orphan code cleanup",
};

const QUEUE_ORDER = ["gb_webhook_replay", "gb_refund_apply", "gb_orphan_code_cleanup"];

function formatDate(iso: string | null): string {
  if (!iso) return "None";
  return new Date(iso).toLocaleString();
}

function depthClass(depth: number): string {
  if (depth > 0) return "badge-warning";
  return "badge-success";
}

export function QueueStatusPanel({ rows, error }: QueueStatusPanelProps): JSX.Element {
  const sortedRows = [...rows].sort((a, b) => {
    const aIndex = QUEUE_ORDER.indexOf(a.queue_name);
    const bIndex = QUEUE_ORDER.indexOf(b.queue_name);
    return (aIndex === -1 ? QUEUE_ORDER.length : aIndex) - (bIndex === -1 ? QUEUE_ORDER.length : bIndex);
  });

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="font-semibold text-lg">Givebutter Queue Status</h2>
      </div>
      <div className="card-body">
        {error && (
          <div className="alert alert-warning mb-4">
            <span>Queue status unavailable: {error}</span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Queue</th>
                <th>Depth</th>
                <th className="hidden sm:table-cell">Max reads</th>
                <th className="hidden sm:table-cell">Oldest message</th>
                <th>Archived</th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-base-content/60">
                    No queue status available
                  </td>
                </tr>
              ) : (
                sortedRows.map((row) => (
                  <tr key={row.queue_name}>
                    <td>
                      <div className="font-medium">{QUEUE_LABELS[row.queue_name] ?? row.queue_name}</div>
                      <div className="font-mono text-base-content/60 text-xs sm:hidden">{row.queue_name}</div>
                    </td>
                    <td>
                      <span className={`badge ${depthClass(row.depth)}`}>{row.depth}</span>
                    </td>
                    <td className="hidden sm:table-cell">{row.max_read_ct}</td>
                    <td className="hidden whitespace-nowrap sm:table-cell">{formatDate(row.oldest_enqueued_at)}</td>
                    <td>
                      <div>{row.archived_count}</div>
                      <div className="text-base-content/60 text-xs">{formatDate(row.latest_archived_at)}</div>
                    </td>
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
