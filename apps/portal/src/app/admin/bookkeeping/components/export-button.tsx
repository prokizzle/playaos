"use client";

import { useState } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";
import { Download, Loader2 } from "lucide-react";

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
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      logError(err, { action: "bookkeeping/export", extra: { year } });
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <Button variant="outline" size="sm" loading={isExporting} onClick={handleExport}>
      {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
      Export
    </Button>
  );
}
