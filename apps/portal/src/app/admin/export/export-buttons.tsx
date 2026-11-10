"use client";

import { useState } from "react";

import type { SheetdbSyncResult } from "@playa-os/portal-data/sheetdb/service";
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
import { syncAllGoogleSheets } from "./sheets-actions";

interface ExportButtonsProps {
  type: "all" | "master" | "kitchen" | "infrastructure" | "build_strike";
  /** The scope the page rendered (ADR-132); each export re-authorizes it. */
  scopeToken: string;
}

export function ExportButtons({ type, scopeToken }: ExportButtonsProps) {
  const [isLoading, setIsLoading] = useState(false);

  async function handleExport() {
    setIsLoading(true);

    try {
      let result:
        | { filename: string; content: string; contentType: string }
        | { filename: string; content: string; contentType: string }[];

      switch (type) {
        case "all":
          result = await exportAllPackets(scopeToken);
          break;
        case "master":
          result = await exportMasterPacket(scopeToken);
          break;
        case "kitchen":
          result = await exportKitchenPacket(scopeToken);
          break;
        case "infrastructure":
          result = await exportInfrastructurePacket(scopeToken);
          break;
        case "build_strike":
          result = await exportBuildStrikePacket(scopeToken);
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
  syncAction: () => Promise<Result<SheetdbSyncResult>>;
  label: string;
}

export function SyncToSheetsButton({ syncAction, label }: SyncToSheetsButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);

  async function handleSync() {
    setIsLoading(true);
    setStatus(null);

    try {
      const result = await syncAction();

      if (result.success) {
        setStatus({
          type: "success",
          message: `Synced ${result.data.year}: ${result.data.tabs.map((tab) => `${tab.name} (${tab.rows} rows)`).join(", ")}`,
        });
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

export function SyncAllSheetsButton({ scopeToken }: { scopeToken: string }) {
  return <SyncToSheetsButton syncAction={() => syncAllGoogleSheets(scopeToken)} label="Sync All Seven Tabs" />;
}
