import { getActiveYear } from "../queries/active-year";
import { sheetdb } from "./client";
import { requireSheetdbConfig } from "./config";
import { SheetdbError, SheetdbNotEnabledError, SheetdbSheetEmptyError, SheetdbSheetNotFoundError } from "./errors";
import { buildUnifiedExportTabs } from "./unified-export";

/**
 * One-way Google Sheets sync (PLA-1187).
 *
 * Reads the camp's active year from the database, builds the seven unified tabs,
 * and clears + rewrites each one through SheetDB. The database is the source of
 * truth; the sheet is never read back. A missing or header-less tab is a setup
 * error the operator must fix in the spreadsheet, so the failure names the tab.
 */

export interface SheetdbSyncResult {
  year: number;
  tabs: { name: string; rows: number }[];
}

interface TabFailure {
  name: string;
  error: Error;
}

function fixHint(error: Error): string {
  if (error instanceof SheetdbSheetNotFoundError) return "add a tab with that exact name";
  if (error instanceof SheetdbSheetEmptyError) return "add a header row to that tab";
  return "";
}

export async function syncGoogleSheets(orgId: string): Promise<SheetdbSyncResult> {
  const { apiId } = await requireSheetdbConfig(orgId);
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) throw new SheetdbNotEnabledError("Configure an active camp year before syncing Google Sheets");
  const year = activeYear.year;
  const tabs = await buildUnifiedExportTabs(orgId, year);
  const client = sheetdb(apiId);

  const synced: { name: string; rows: number }[] = [];
  const failures: TabFailure[] = [];

  for (const { sheetName, rows } of tabs) {
    try {
      await client.sync(rows, sheetName);
      synced.push({ name: sheetName, rows: rows.length });
    } catch (error) {
      const err = error instanceof Error ? error : new SheetdbError(String(error), { cause: error });
      failures.push({ name: sheetName, error: err });
    }
  }

  if (failures.length > 0) {
    const details = failures
      .map(({ name, error }) => {
        const hint = fixHint(error);
        return hint ? `${name} (${error.message} — ${hint})` : `${name} (${error.message})`;
      })
      .join("; ");
    const syncedNames = synced.map((t) => t.name).join(", ") || "(none)";
    throw new SheetdbError(`Google Sheets sync incomplete. Synced: ${syncedNames}. Failed: ${details}`, {
      cause: failures[0].error,
    });
  }

  return { year, tabs: synced };
}
