"use client";

import { useState, useTransition } from "react";

import { Button } from "@playaos/ui-kit";
import { CheckCircle, Upload } from "lucide-react";

import type { SyncResult } from "./actions";
import { syncMembersToGoogleContacts } from "./actions";

interface SyncStatusProps {
  preview: Array<{ name: string; email: string | null; phone: string | null; playaName: string | null }>;
  totalCount: number;
  /** The scope the page rendered (ADR-132); the sync re-authorizes it. */
  scopeToken: string;
}

export function SyncStatus({ preview, totalCount, scopeToken }: SyncStatusProps) {
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<SyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleSync() {
    if (!confirm(`This will create or update ${totalCount} contacts in your Google Contacts. Continue?`)) return;

    setResult(null);
    setError(null);
    startTransition(async () => {
      const res = await syncMembersToGoogleContacts(scopeToken);
      if (res.success) {
        setResult(res.data);
      } else {
        setError(res.error);
      }
    });
  }

  return (
    <div className="space-y-6">
      {result && (
        <div className="alert alert-success">
          <CheckCircle className="h-5 w-5" />
          <div>
            <p className="font-semibold">Sync complete!</p>
            <p className="text-sm">
              Created {result.created}, skipped {result.skipped} (already existed) — added to{" "}
              <code>&quot;{result.groupName}&quot;</code>
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="alert alert-error">
          <p>{error}</p>
        </div>
      )}

      <div className="flex items-center gap-4">
        <Button variant="primary" disabled={totalCount === 0} loading={isPending} onClick={handleSync}>
          {isPending ? (
            "Syncing..."
          ) : (
            <>
              <Upload className="h-4 w-4" />
              Sync {totalCount} Members to Google Contacts
            </>
          )}
        </Button>
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="table-sm table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Phone</th>
              <th>Playa Name</th>
            </tr>
          </thead>
          <tbody>
            {preview.map((m) => (
              <tr key={m.email ?? m.name}>
                <td>{m.name || "—"}</td>
                <td className="text-base-content/60">{m.email ?? "No email on file"}</td>
                <td className="text-base-content/60">{m.phone || "—"}</td>
                <td className="text-base-content/60">{m.playaName || "—"}</td>
              </tr>
            ))}
            {totalCount > preview.length && (
              <tr>
                <td colSpan={4} className="text-center text-base-content/40 text-sm">
                  ...and {totalCount - preview.length} more
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
