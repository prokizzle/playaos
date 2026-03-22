"use client";

import { useState } from "react";

import { Download, Loader2 } from "lucide-react";

import { logError } from "@/lib/errors/logger";

interface ExportButtonProps {
  year: number;
}

export function ExportButton({ year }: ExportButtonProps) {
  const [isExporting, setIsExporting] = useState(false);

  async function handleExport() {
    setIsExporting(true);
    try {
      const res = await fetch(`/api/admin/bookkeeping/export?year=${year}`);
      if (!res.ok) {
        throw new Error(`Export failed: ${res.statusText}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `bookkeeping-${year}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      logError(err, { action: "bookkeeping/export", extra: { year } });
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <button type="button" className="btn btn-outline btn-sm" onClick={handleExport} disabled={isExporting}>
      {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
      Export
    </button>
  );
}
