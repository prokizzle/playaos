"use client";

import { CheckCircle, Loader2, XCircle } from "lucide-react";

interface SyncResult {
  total: number;
  synced: number;
  created: number;
  updated: number;
  failed: number;
  errors: Array<{ profileId: string; name: string; error: string }>;
}

interface SyncProgressProps {
  isRunning: boolean;
  result: SyncResult | null;
  onRetry: (profileId: string) => void;
  onDismiss: () => void;
}

export function SyncProgress({ isRunning, result, onRetry, onDismiss }: SyncProgressProps) {
  if (isRunning) {
    return (
      <div className="alert">
        <Loader2 className="size-5 animate-spin" />
        <span>Syncing contacts to Google...</span>
      </div>
    );
  }

  if (!result) {
    return null;
  }

  if (result.failed === 0) {
    return (
      <div className="alert alert-success">
        <CheckCircle className="size-5" />
        <div>
          <span>
            Sync complete: {result.synced} contacts synced ({result.created} created, {result.updated} updated).
          </span>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    );
  }

  return (
    <div className="alert alert-warning">
      <XCircle className="size-5" />
      <div className="flex-1">
        <span>
          Sync complete: {result.synced} synced, {result.failed} failed.
        </span>
        <details className="mt-2">
          <summary className="cursor-pointer font-medium text-sm">View errors ({result.errors.length})</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {result.errors.map((err) => (
              <li key={err.profileId} className="flex items-center justify-between">
                <span>
                  {err.name}: {err.error}
                </span>
                <button type="button" className="btn btn-ghost btn-xs" onClick={() => onRetry(err.profileId)}>
                  Retry
                </button>
              </li>
            ))}
          </ul>
        </details>
      </div>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  );
}
