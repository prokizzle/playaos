"use client";

import type { JSX } from "react";
import { useState } from "react";

import { Download, Loader2 } from "lucide-react";

import { logError } from "@/lib/errors/logger";

interface MonarchExportOptions {
  startDate?: string;
  endDate?: string;
}

export interface MonarchExportButtonActions {
  exportForMonarch: (options: MonarchExportOptions) => Promise<string>;
}

interface MonarchExportButtonProps {
  actions: MonarchExportButtonActions;
}

export const MonarchExportButton = ({ actions }: MonarchExportButtonProps): JSX.Element => {
  const [isExporting, setIsExporting] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    return d.toISOString().split("T")[0];
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().split("T")[0]);

  async function handleExport() {
    setIsExporting(true);
    try {
      const csv = await actions.exportForMonarch({ startDate, endDate });

      // Create download
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;

      // Generate filename with date range
      link.download = `monarch-export-${startDate}-to-${endDate}.csv`;

      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setIsDialogOpen(false);
    } catch (error) {
      logError(error, { action: "exportForMonarch" });
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-outline" onClick={() => setIsDialogOpen(true)}>
        <Download className="mr-2 h-4 w-4" />
        Export for Monarch
      </button>

      {/* Export Dialog */}
      {isDialogOpen && (
        <div className="modal modal-open">
          <div className="modal-box">
            <h3 className="font-bold text-lg">Export for Monarch Money</h3>
            <p className="py-2 text-base-content/60 text-sm">Export payments as CSV for import into Monarch Money.</p>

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
              <button type="button" className="btn btn-outline" onClick={() => setIsDialogOpen(false)}>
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
          <button type="button" className="modal-backdrop" onClick={() => setIsDialogOpen(false)}>
            close
          </button>
        </div>
      )}
    </>
  );
};
