"use client";

import type { JSX } from "react";
import { useRef, useState } from "react";

import { CheckCircle, Download, Loader2, Sheet, XCircle } from "lucide-react";

import type { ExportResult } from "@/app/(portal)/admin/bookkeeping/exports/actions";
import { type GoogleSheetsSyncResult, syncGoogleSheets } from "@/app/(portal)/admin/bookkeeping/exports/sheets-actions";
import type { Result } from "@/lib/errors/result";

export interface ExportButtonsActions {
  exportAction: () => Promise<ExportResult | ExportResult[]>;
}

interface ExportButtonsProps {
  label: string;
  fullWidth?: boolean;
  actions: ExportButtonsActions;
}

export function ExportButtons({ label, fullWidth = false, actions }: ExportButtonsProps): JSX.Element {
  const [isLoading, setIsLoading] = useState(false);

  async function handleExport() {
    setIsLoading(true);

    try {
      const result = await actions.exportAction();

      // Handle multiple files (e.g. exportAllPackets)
      if (Array.isArray(result)) {
        for (const file of result) {
          downloadFile(file.filename, file.content, file.contentType);
        }
      } else {
        downloadFile(result.filename, result.content, result.contentType);
      }
    } finally {
      setIsLoading(false);
    }
  }

  function downloadFile(filename: string, content: string, contentType: string) {
    const blob = new Blob([content], { type: contentType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <button
      type="button"
      onClick={handleExport}
      disabled={isLoading}
      className={`btn btn-primary ${fullWidth ? "w-full" : ""}`}
    >
      {isLoading ? (
        <>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Generating...
        </>
      ) : (
        <>
          <Download className="mr-2 h-4 w-4" />
          {label}
        </>
      )}
    </button>
  );
}

interface SyncToSheetsButtonProps {
  syncAction: () => Promise<Result<GoogleSheetsSyncResult>>;
  label: string;
}

export function SyncToSheetsButton({ syncAction, label }: SyncToSheetsButtonProps) {
  const confirmRef = useRef<HTMLDialogElement>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);

  async function handleSync() {
    setIsLoading(true);
    setStatus(null);

    try {
      const result = await syncAction();

      if (result.success) {
        const { tabs } = result.data;
        const parts = tabs.map((t) => `${t.name}: ${t.rows}`);
        setStatus({
          type: "success",
          message: `Synced — ${parts.join(" · ")}`,
        });
      } else {
        setStatus({ type: "error", message: result.error });
      }
    } catch {
      setStatus({ type: "error", message: "Failed to sync — check console for details" });
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-base-content/70 text-xs leading-snug">
        Pushes categorized tabs (members, shifts, shelters, kitchen, and so on) to your SheetDB-linked Google Sheet —
        each tab is cleared and rewritten. Download CSV packets first if you need a local backup.
      </p>
      <button
        type="button"
        onClick={() => confirmRef.current?.showModal()}
        disabled={isLoading}
        className="btn btn-secondary w-full"
      >
        {isLoading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Syncing...
          </>
        ) : (
          <>
            <Sheet className="mr-2 h-4 w-4" />
            {label}
          </>
        )}
      </button>

      <dialog ref={confirmRef} className="modal">
        <div className="modal-box">
          <h3 className="font-bold text-lg">Replace Sheet rows?</h3>
          <p className="py-3 text-base-content/70 text-sm leading-relaxed">
            This clears and rewrites each <strong>worksheet tab</strong> in your SheetDB-linked Google Sheet. It does
            not create new files — download CSV packets first if you need a non-destructive copy.
          </p>
          <div className="modal-action">
            <form method="dialog">
              <button type="submit" className="btn btn-ghost">
                Cancel
              </button>
            </form>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                confirmRef.current?.close();
                void handleSync();
              }}
            >
              Replace and sync
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>

      {status && (
        <div className={`alert ${status.type === "success" ? "alert-success" : "alert-error"} text-sm`}>
          {status.type === "success" ? <CheckCircle className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
          <span>{status.message}</span>
        </div>
      )}
    </div>
  );
}

export function SyncCamperInfoButton() {
  return <SyncToSheetsButton syncAction={syncGoogleSheets} label="Sync to Google Sheets" />;
}
