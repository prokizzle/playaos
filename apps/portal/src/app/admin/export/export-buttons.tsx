"use client";

import { useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { CheckCircle, Download, Loader2, Sheet, XCircle } from "lucide-react";

import {
  exportAllPackets,
  exportBuildStrikePacket,
  exportInfrastructurePacket,
  exportKitchenPacket,
  exportMasterPacket,
} from "./actions";
import { syncCamperInfoToSheets, syncPurchaseListToSheets } from "./sheets-actions";

interface ExportButtonsProps {
  type: "all" | "master" | "kitchen" | "infrastructure" | "build_strike";
}

export function ExportButtons({ type }: ExportButtonsProps) {
  const [isLoading, setIsLoading] = useState(false);

  async function handleExport() {
    setIsLoading(true);

    try {
      let result:
        | { filename: string; content: string; contentType: string }
        | { filename: string; content: string; contentType: string }[];

      switch (type) {
        case "all":
          result = await exportAllPackets();
          break;
        case "master":
          result = await exportMasterPacket();
          break;
        case "kitchen":
          result = await exportKitchenPacket();
          break;
        case "infrastructure":
          result = await exportInfrastructurePacket();
          break;
        case "build_strike":
          result = await exportBuildStrikePacket();
          break;
        default:
          return;
      }

      // Handle multiple files for "all"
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
    <Button
      variant="primary"
      className={`${type === "all" ? "w-full" : ""}`}
      loading={isLoading}
      onClick={handleExport}
    >
      {isLoading ? (
        <>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Generating...
        </>
      ) : (
        <>
          <Download className="mr-2 h-4 w-4" />
          {type === "all" ? "Download All Packets" : "Download CSV"}
        </>
      )}
    </Button>
  );
}

interface SyncToSheetsButtonProps {
  syncAction: () => Promise<Result<{ rowCount: number }>>;
  label: string;
  itemLabel?: string;
}

export function SyncToSheetsButton({ syncAction, label, itemLabel = "rows" }: SyncToSheetsButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);

  async function handleSync() {
    setIsLoading(true);
    setStatus(null);

    try {
      const result = await syncAction();

      if (result.success) {
        setStatus({ type: "success", message: `Synced ${result.data.rowCount} ${itemLabel} to Google Sheets` });
      } else {
        setStatus({ type: "error", message: result.error });
      }
    } catch (err) {
      // Error surfaced via setStatus below — drop console.error (Biome no-console).
      setStatus({
        type: "error",
        message: `Failed to sync${err instanceof Error ? ` — ${err.message}` : ""}`,
      });
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <Button variant="secondary" className="w-full" loading={isLoading} onClick={handleSync}>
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
      </Button>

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
  return <SyncToSheetsButton syncAction={syncCamperInfoToSheets} label="Sync Camper Info" itemLabel="members" />;
}

export function SyncPurchaseListButton() {
  return <SyncToSheetsButton syncAction={syncPurchaseListToSheets} label="Sync Purchase List" itemLabel="items" />;
}
