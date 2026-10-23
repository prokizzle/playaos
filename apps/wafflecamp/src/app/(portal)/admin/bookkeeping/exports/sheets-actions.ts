"use server";

import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { resolveBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { getOperationalCampYear } from "@/lib/queries/camp-years";
import { SheetEmptyError, SheetNotFoundError, sheetdb } from "@/lib/sheetdb/client";
import { createClient } from "@/lib/supabase/server";

import { buildUnifiedExportTabs } from "./sheets-unified-export";

const formatCaughtSyncError = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  if (error !== null && typeof error === "object" && "message" in error) {
    const m = (error as { message?: unknown }).message;
    if (typeof m === "string" && m.length > 0) {
      return m;
    }
  }
  return String(error);
};

/** Result of syncing categorized tabs to the single SheetDB-backed Google Sheet. */
export interface GoogleSheetsSyncResult {
  year: number;
  tabs: { name: string; rows: number }[];
}

/**
 * Sync live camp data to one Google Sheet via SheetDB (`SHEETDB_EXPORT_API_ID`).
 * Creates/replaces rows per worksheet tab (Members, Shift signups, Shelters, …).
 * Destructive per tab — confirm in UI first.
 */
export async function syncGoogleSheets(): Promise<Result<GoogleSheetsSyncResult>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("bookkeeping") === "playaos") {
        const domains = await requirePlayaosAdmin();
        return domains.bookkeeping.syncGoogleSheets();
      }
      await requireAuth();

      const apiId = process.env.SHEETDB_EXPORT_API_ID;
      if (!apiId) {
        throw new Error("Set SHEETDB_EXPORT_API_ID to sync Google Sheets (one SheetDB API per spreadsheet)");
      }

      const supabase = await createClient();
      const year = await getOperationalCampYear(supabase);

      const payloads = await buildUnifiedExportTabs(supabase, year);
      const client = sheetdb(apiId);
      const tabs: { name: string; rows: number }[] = [];
      const failures: { name: string; error: Error }[] = [];

      for (const { sheetName, rows } of payloads) {
        try {
          await client.sync(rows, sheetName);
          tabs.push({ name: sheetName, rows: rows.length });
        } catch (error) {
          const err = error instanceof Error ? error : new Error(formatCaughtSyncError(error), { cause: error });
          failures.push({ name: sheetName, error: err });
        }
      }

      if (failures.length > 0) {
        const missingSheets = failures.filter((f) => f.error instanceof SheetNotFoundError);
        const emptySheets = failures.filter((f) => f.error instanceof SheetEmptyError);
        const synced = tabs.map((t) => t.name).join(", ");
        const failedParts = failures.map((f) => `${f.name} (${f.error.message})`).join(", ");

        let message = `Google Sheets sync partially completed. Already synced: ${synced || "(none)"}. Failed: ${failedParts}`;

        if (missingSheets.length > 0) {
          const missing = missingSheets.map((f) => `"${f.name}"`).join(", ");
          message += `. Fix: open the Google Sheet and create tabs named ${missing}, then sync again.`;
        }
        if (emptySheets.length > 0) {
          const headerInstructions = emptySheets
            .map((f) => {
              const payload = payloads.find((p) => p.sheetName === f.name);
              const headers =
                payload && payload.rows.length > 0
                  ? Object.keys(payload.rows[0]).join(", ")
                  : "headers unavailable — check a populated tab for column reference";
              return `"${f.name}" → row 1: ${headers}`;
            })
            .join("; ");
          message += `. Fix: open the Google Sheet and add headers to empty tabs — ${headerInstructions} — then sync again.`;
        }
        throw new ActionError(message, "NOT_FOUND");
      }

      return { year, tabs };
    },
    { action: "syncGoogleSheets" },
  );
}

export async function syncCamperInfoToSheets(): Promise<Result<GoogleSheetsSyncResult>> {
  return syncGoogleSheets();
}
