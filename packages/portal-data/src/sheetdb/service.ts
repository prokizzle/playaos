import { sheetdb } from "./client";
import { requireSheetdbConfig } from "./config";
import { SheetdbError, SheetdbSheetEmptyError, SheetdbSheetNotFoundError } from "./errors";
import { buildUnifiedExportTabs } from "./unified-export";

/**
 * One-way Google Sheets sync (PLA-1187).
 *
 * Builds the seven unified tabs for the requested scope — one event, or a camp year — and
 * clears + rewrites each one through SheetDB. The caller resolves the scope (playa-0i3qp.11.5.8). The database is the source of
 * truth; the sheet is never read back. A missing or header-less tab is a setup
 * error the operator must fix in the spreadsheet, so the failure names the tab.
 */

export interface SheetdbSyncResult {
  year: number;
  /** The event exported, or null when the camp year was exported. */
  eventId: string | null;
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

/** An already-resolved export scope (ADR-132): an event inside the org, or a camp year. */
export interface SheetdbSyncScope {
  year: number;
  eventId?: string;
}

export async function syncGoogleSheets(orgId: string, scope: SheetdbSyncScope): Promise<SheetdbSyncResult> {
  const { apiId } = await requireSheetdbConfig(orgId);
  const { year, eventId } = scope;
  const tabs = await buildUnifiedExportTabs(orgId, year, eventId);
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

  return { year, eventId: eventId ?? null, tabs: synced };
}
