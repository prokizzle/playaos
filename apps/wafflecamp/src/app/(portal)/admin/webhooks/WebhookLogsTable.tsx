"use client";

import type { JSX } from "react";
import { useState } from "react";

import { formatDistanceToNow } from "date-fns";
import { RefreshCw } from "lucide-react";

import type { Result } from "@/lib/errors/result";
import type { WebhookCandidate } from "@/lib/queries/webhook-match";
import type { Json } from "@/types/database";

import { MatchCandidatesModal } from "./MatchCandidatesModal";
import { webhookPayloadSummary } from "./webhook-payload-summary";

export interface WebhookLogsTableActions {
  retryWebhook: (id: string) => Promise<Result<void>>;
  retryAllFailed: () => Promise<Result<{ queued: number; failed: number }>>;
  matchFailedWebhook: (
    id: string,
    selection: { kind: "candidate"; profileId: string } | { kind: "email"; email: string },
  ) => Promise<Result<void>>;
  rankCandidates: (payer: {
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
  }) => Promise<WebhookCandidate[]>;
}

interface WebhookLog {
  id: string;
  provider: string;
  event_type: string;
  processing_status: string | null;
  error_message: string | null;
  created_at: string | null;
  processed_at: string | null;
  payload: unknown; // Will be Json from DB
}

interface WebhookLogsTableProps {
  logs: WebhookLog[];
  failedCount: number;
  retryQueued?: boolean;
  actions: WebhookLogsTableActions;
}

const STATUS_CLASSES: Record<string, string> = {
  processed: "badge-success",
  failed: "badge-error",
  pending: "badge-warning",
};

export function WebhookLogsTable({
  logs,
  failedCount,
  actions,
  retryQueued = false,
}: WebhookLogsTableProps): JSX.Element {
  const [retrying, setRetrying] = useState<Set<string>>(new Set());
  const [retryingAll, setRetryingAll] = useState(false);
  const [results, setResults] = useState<Record<string, "ok" | "err">>({});
  const [bulkResult, setBulkResult] = useState<{ queued: number; failed: number } | null>(null);
  const [matchTarget, setMatchTarget] = useState<WebhookLog | null>(null);

  async function handleRetry(id: string) {
    setRetrying((prev) => new Set(prev).add(id));
    try {
      const result = await actions.retryWebhook(id);
      setResults((prev) => ({ ...prev, [id]: result.success ? "ok" : "err" }));
    } catch {
      setResults((prev) => ({ ...prev, [id]: "err" }));
    } finally {
      setRetrying((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  async function handleRetryAll() {
    setRetryingAll(true);
    setBulkResult(null);
    try {
      const result = await actions.retryAllFailed();
      if (result.success) {
        setBulkResult(result.data);
      }
    } finally {
      setRetryingAll(false);
    }
  }

  return (
    <div className="space-y-4">
      {failedCount > 0 && (
        <div className="flex items-center justify-between">
          <p className="text-base-content/70 text-sm">
            {failedCount} failed webhook{failedCount !== 1 ? "s" : ""} require attention
          </p>
          <button type="button" className="btn btn-error btn-sm" onClick={handleRetryAll} disabled={retryingAll}>
            {retryingAll ? <span className="loading loading-spinner loading-xs" /> : <RefreshCw className="h-4 w-4" />}
            Retry All Failed
          </button>
        </div>
      )}

      {bulkResult && (
        <div className={`alert ${bulkResult.failed === 0 ? "alert-success" : "alert-warning"}`}>
          <span>
            Queued <strong>{bulkResult.queued}</strong> for replay
            {bulkResult.failed > 0 && (
              <>
                ; <strong>{bulkResult.failed}</strong> failed to enqueue
              </>
            )}
          </span>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Event</th>
              <th>Provider</th>
              <th>Payer</th>
              <th>Email</th>
              <th>Amount</th>
              <th>Status</th>
              <th>When</th>
              <th>Error</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-base-content/60">
                  No webhook logs found
                </td>
              </tr>
            ) : (
              logs.map((log) => {
                const summary = webhookPayloadSummary(log.provider, log.payload as Json);
                const amountLabel =
                  summary.amount != null
                    ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(summary.amount)
                    : "—";
                const whenLabel = log.created_at
                  ? formatDistanceToNow(new Date(log.created_at), { addSuffix: true })
                  : "—";
                const errorLabel =
                  log.error_message && log.error_message.length > 60
                    ? `${log.error_message.slice(0, 60)}…`
                    : (log.error_message ?? "—");

                return (
                  <tr key={log.id}>
                    <td className="font-mono text-sm">{log.event_type}</td>
                    <td className="font-mono text-sm">{log.provider}</td>
                    <td className="whitespace-nowrap text-sm">{summary.payerName ?? "—"}</td>
                    <td className="text-sm">{summary.payerEmail ?? "—"}</td>
                    <td className="whitespace-nowrap text-sm">{amountLabel}</td>
                    <td>
                      <span className={`badge ${STATUS_CLASSES[log.processing_status ?? ""] ?? "badge-ghost"}`}>
                        {log.processing_status ?? "unknown"}
                      </span>
                      {results[log.id] === "ok" && (
                        <span className="badge badge-success ml-1">{retryQueued ? "queued ✓" : "retried ✓"}</span>
                      )}
                      {results[log.id] === "err" && <span className="badge badge-error ml-1">retry failed</span>}
                    </td>
                    <td className="whitespace-nowrap text-sm">{whenLabel}</td>
                    <td className="max-w-xs truncate text-base-content/70 text-xs">{errorLabel}</td>
                    <td>
                      {log.processing_status === "failed" && log.provider === "givebutter" && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => handleRetry(log.id)}
                          disabled={retrying.has(log.id)}
                          aria-label="Retry webhook"
                        >
                          {retrying.has(log.id) ? (
                            <span className="loading loading-spinner loading-xs" />
                          ) : (
                            <RefreshCw className="h-3 w-3" />
                          )}
                        </button>
                      )}
                      {log.processing_status === "failed" && log.provider === "givebutter" && (
                        <button
                          type="button"
                          className="btn btn-primary btn-xs ml-1"
                          onClick={() => setMatchTarget(log)}
                        >
                          Match
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {matchTarget && (
        <MatchCandidatesModal
          row={matchTarget}
          onClose={() => setMatchTarget(null)}
          actions={{
            matchFailedWebhook: actions.matchFailedWebhook,
            rankCandidates: actions.rankCandidates,
          }}
        />
      )}
    </div>
  );
}
