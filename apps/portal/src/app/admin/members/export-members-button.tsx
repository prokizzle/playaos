"use client";

import { useState } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";
import { Download, Loader2 } from "lucide-react";

import { exportMembersForResend } from "./export-actions";
export function ExportMembersButton() {
  const [isExporting, setIsExporting] = useState(false);

  async function handleExport() {
    setIsExporting(true);
    try {
      const result = await exportMembersForResend();

      if (!result.success) {
        logError(result.error, { action: "exportMembersForResend" });
        return;
      }

      const blob = new Blob([result.data], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const slug = process.env.NEXT_PUBLIC_CAMP_SHORT_NAME?.toLowerCase().replace(/\s+/g, "-") || "camp";
      link.download = `${slug}-members-resend-${new Date().toISOString().split("T")[0]}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      logError(error, { action: "exportMembersForResend" });
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <Button variant="outline" loading={isExporting} onClick={handleExport}>
      {isExporting ? (
        <>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Exporting...
        </>
      ) : (
        <>
          <Download className="mr-2 h-4 w-4" />
          Export for Resend
        </>
      )}
    </Button>
  );
}
