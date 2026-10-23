"use client";

import { useState } from "react";

import { Loader2, Mail } from "lucide-react";

import { logError } from "@/lib/errors/logger";

export interface ResendContactSyncPanelActions {
  setupContactSync: () => Promise<
    | { success: true; data: { segmentIds: Record<string, string>; failedSegments: string[] } }
    | { success: false; error: string }
  >;
  triggerContactSync: () => Promise<
    | { success: true; data: { synced: number; failed: number; skipped?: boolean; message?: string } }
    | { success: false; error: string }
  >;
}

interface ResendContactSyncPanelProps {
  actions: ResendContactSyncPanelActions;
}

export function ResendContactSyncPanel({ actions }: ResendContactSyncPanelProps) {
  const [setupLoading, setSetupLoading] = useState(false);
  const [syncLoading, setSyncLoading] = useState(false);
  const [setupResult, setSetupResult] = useState<{
    segmentIds: Record<string, string>;
    failedSegments: string[];
  } | null>(null);
  const [syncResult, setSyncResult] = useState<{
    synced: number;
    failed: number;
    skipped?: boolean;
    message?: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSetup() {
    setError(null);
    setSetupResult(null);
    setSetupLoading(true);
    try {
      const result = await actions.setupContactSync();
      if (result.success) {
        setSetupResult(result.data);
      } else {
        setError(result.error);
      }
    } catch (err) {
      logError(err, { action: "ResendContactSyncPanel.setup" });
      setError("Setup failed");
    } finally {
      setSetupLoading(false);
    }
  }

  async function handleSync() {
    setError(null);
    setSyncResult(null);
    setSyncLoading(true);
    try {
      const result = await actions.triggerContactSync();
      if (result.success) {
        setSyncResult(result.data);
      } else {
        setError(result.error);
      }
    } catch (err) {
      logError(err, { action: "ResendContactSyncPanel.sync" });
      setError("Sync failed");
    } finally {
      setSyncLoading(false);
    }
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body gap-3">
        <div className="flex items-start gap-2">
          <Mail className="mt-0.5 size-5 shrink-0 text-base-content/70" />
          <div>
            <h2 className="font-semibold text-base-content">Resend contact sync</h2>
            <p className="mt-1 text-base-content/70 text-sm">
              Create contact properties and segments in Resend for broadcast emails. Run one-time setup first, then add
              the segment IDs to your environment. Sync pushes active/approved members to Resend and keeps segment
              membership up to date. Super admin only.
            </p>
          </div>
        </div>

        {error && (
          <div className="alert alert-error">
            <span>{error}</span>
          </div>
        )}

        {setupResult && (
          <>
            {setupResult.failedSegments.length > 0 && (
              <div className="alert alert-warning">
                <span>
                  {setupResult.failedSegments.length} segment(s) failed to create:{" "}
                  {setupResult.failedSegments.join(", ")}. Check Resend dashboard and retry.
                </span>
              </div>
            )}
            <div className="alert alert-success flex flex-col gap-2">
              <span className="font-medium">Segments created. Add these to your .env:</span>
              <pre className="overflow-x-auto rounded bg-base-200 p-2 font-mono text-xs">
                {Object.entries(setupResult.segmentIds)
                  .filter(([, id]) => id)
                  .map(([key, id]) => `RESEND_SEGMENT_${key.replace(/([A-Z])/g, "_$1").toUpperCase()}=${id}`)
                  .join("\n")}
              </pre>
            </div>
          </>
        )}

        {syncResult !== null && (
          <div className={`alert ${syncResult.skipped ? "alert-warning" : "alert-success"}`}>
            <span>
              {syncResult.skipped
                ? (syncResult.message ?? "Contact sync is not configured.")
                : `Synced ${syncResult.synced} contacts${syncResult.failed > 0 ? `, ${syncResult.failed} failed` : ""}.`}
            </span>
          </div>
        )}

        <div className="card-actions mt-1 flex-wrap gap-2">
          <button
            type="button"
            onClick={handleSetup}
            disabled={setupLoading || syncLoading}
            className="btn btn-outline btn-sm"
          >
            {setupLoading ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Setting up...
              </>
            ) : (
              "One-time setup"
            )}
          </button>
          <button
            type="button"
            onClick={handleSync}
            disabled={setupLoading || syncLoading}
            className="btn btn-primary btn-sm"
          >
            {syncLoading ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Syncing...
              </>
            ) : (
              "Sync all contacts"
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
