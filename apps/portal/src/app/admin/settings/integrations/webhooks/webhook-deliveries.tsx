"use client";

import { useEffect, useState } from "react";

import { Loader2 } from "lucide-react";

import type { WebhookDeliveryListItem } from "./webhooks-actions";

interface ListResult {
  success: boolean;
  data?: WebhookDeliveryListItem[];
  error?: string;
}

interface WebhookDeliveriesProps {
  endpointId: string;
  listAction: (endpointId: string) => Promise<ListResult>;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString();
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "delivered":
      return "badge-success";
    case "failed":
      return "badge-error";
    case "circuit_broken":
      return "badge-warning";
    default:
      return "badge-ghost";
  }
}

export function WebhookDeliveries({ endpointId, listAction }: WebhookDeliveriesProps) {
  const [deliveries, setDeliveries] = useState<WebhookDeliveryListItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listAction(endpointId)
      .then((result) => {
        if (cancelled) return;
        if (result.success) {
          setDeliveries(result.data ?? []);
        } else {
          setError(result.error ?? "Failed to load deliveries");
        }
      })
      .catch(() => {
        if (!cancelled) setError("Failed to load deliveries");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [endpointId, listAction]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-base-content/60 text-sm">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading recent deliveries…</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="alert alert-error alert-sm">
        <span>{error}</span>
      </div>
    );
  }

  if (!deliveries || deliveries.length === 0) {
    return <p className="text-base-content/60 text-sm">No deliveries yet.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="table-sm table">
        <thead>
          <tr>
            <th>Event</th>
            <th>Status</th>
            <th>Attempts</th>
            <th>Last error</th>
            <th>Created</th>
            <th>Delivered</th>
          </tr>
        </thead>
        <tbody>
          {deliveries.map((d) => (
            <tr key={d.id}>
              <td>
                <code className="text-xs">{d.eventType}</code>
              </td>
              <td>
                <span className={`badge badge-sm ${statusBadgeClass(d.status)}`}>{d.status}</span>
              </td>
              <td className="text-xs">{d.attempts}</td>
              <td className="max-w-xs truncate text-base-content/70 text-xs" title={d.lastError ?? undefined}>
                {d.lastError ?? "—"}
              </td>
              <td className="text-base-content/70 text-xs">{formatDateTime(d.createdAt)}</td>
              <td className="text-base-content/70 text-xs">{formatDateTime(d.deliveredAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
