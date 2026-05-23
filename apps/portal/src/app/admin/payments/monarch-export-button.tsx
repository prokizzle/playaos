"use client";

import { useRef, useState } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Download, Loader2 } from "lucide-react";

interface MonarchExportButtonActions {
  exportForMonarch: (options: { startDate: string; endDate: string }) => Promise<Result<string>>;
}

interface MonarchExportButtonProps {
  actions: MonarchExportButtonActions;
}

export function MonarchExportButton({ actions }: MonarchExportButtonProps) {
  // `<input type="date">` wants a local-tz YYYY-MM-DD. toISOString() ships
  // UTC, so users west of UTC saw yesterday's date pre-filled.
  const toLocalDateInput = (date: Date) => {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().split("T")[0];
  };

  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    return toLocalDateInput(d);
  });
  const [endDate, setEndDate] = useState(() => toLocalDateInput(new Date()));

  async function handleExport() {
    setExportError(null);
    if (startDate > endDate) {
      setExportError("Start date must be on or before end date.");
      return;
    }
    setIsExporting(true);
    try {
      const result = await actions.exportForMonarch({ startDate, endDate });

      if (!result.success) {
        logError(result.error, { action: "exportForMonarch" });
        setExportError(result.error);
        return;
      }

      // Create download
      const blob = new Blob([result.data], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;

      // Generate filename with date range
      link.download = `monarch-export-${startDate}-to-${endDate}.csv`;

      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      dialogRef.current?.close();
    } catch (error) {
      logError(error, { action: "exportForMonarch" });
      setExportError(error instanceof Error ? error.message : "Failed to export Monarch CSV.");
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-outline"
        onClick={() => {
          setExportError(null);
          dialogRef.current?.showModal();
        }}
      >
        <Download className="mr-2 h-4 w-4" />
        Export for Monarch
      </button>

      {/* Export Dialog */}
      <dialog ref={dialogRef} className="modal">
        <div className="modal-box">
          <h3 className="font-bold text-lg">Export for Monarch Money</h3>
          <p className="py-2 text-base-content/60 text-sm">Export payments as CSV for import into Monarch Money.</p>
          {exportError && (
            <div role="alert" className="alert alert-error mt-3">
              <span>{exportError}</span>
            </div>
          )}

          <div className="mt-4 grid grid-cols-2 gap-4">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="monarch-start-date">
                Start Date
              </label>
              <input
                id="monarch-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="monarch-end-date">
                End Date
              </label>
              <input
                id="monarch-end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
          </div>

          <div className="mt-4 rounded-lg bg-base-200 p-4">
            <p className="font-medium text-sm">CSV Format:</p>
            <p className="mt-1 text-base-content/60 text-xs">
              Date, Merchant (Member Name), Category (Fee Tier), Amount
            </p>
          </div>

          <div className="modal-action">
            <button type="button" className="btn btn-outline" onClick={() => dialogRef.current?.close()}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={handleExport} disabled={isExporting}>
              {isExporting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Exporting...
                </>
              ) : (
                <>
                  <Download className="mr-2 h-4 w-4" />
                  Download CSV
                </>
              )}
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
