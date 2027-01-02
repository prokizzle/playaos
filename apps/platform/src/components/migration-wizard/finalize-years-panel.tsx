"use client";

import { useCallback, useEffect, useState, useTransition } from "react";

import type { ImportedYearCompletionRefusal } from "@playa-os/portal-data/settings/camp-year-import-completion";
import { Button, Card } from "@playaos/ui-kit";

import type {
  FinalizeYearResult,
  ImportedYearRow,
  ListImportedYearsResult,
} from "@/app/orgs/[orgId]/migration/finalize-action";
import type { ExcludedTable, ImportedYearPending, PendingTable } from "@/lib/migration-year-pending";

import { useRunActivity } from "./run-activity";

export interface FinalizeYearsActions {
  listYears(input: { sessionHandle: string }): Promise<ListImportedYearsResult>;
  finalizeYear(input: { sessionHandle: string; year: number }): Promise<FinalizeYearResult>;
}

export const LOAD_FAILED =
  "The imported years could not be loaded. Check the source connection, then reload this page.";
export const FINALIZE_FAILED =
  "The finalize request failed before it returned. Reload this page to see the year's status.";

/** Why a year cannot be finalized from this connection, or null when it can be tried. */
export function sourceNote(row: ImportedYearRow): string | null {
  if (row.sourceMatches === null) return "Source project not recorded: run the import again from it.";
  if (!row.sourceMatches) return "Imported from a different source project than the one connected.";
  if (!row.requirementsRecorded) return "Imported before its tables were recorded: run the import again.";
  if (!row.requirementsReadable)
    return "A table an import recorded for this organization could not be read, so nothing could be counted.";
  return null;
}

/** The lifecycle prerequisite that blocks completing `year`, as the operator reads it. */
export function refusalMessage(year: number, detail: ImportedYearCompletionRefusal): string {
  switch (detail.refusal) {
    case "year_missing":
      return `Camp year ${year} no longer exists in this organization, so there is nothing to complete. Nothing changed.`;
    case "year_not_completable":
      return `Camp year ${year} is ${detail.status} here. Finalize completes only an imported planning year, or an active one that is finalized in the source. Nothing changed.`;
    case "another_year_active":
      // Finalize here cannot close that year: for a verified or non-imported year it changes nothing.
      return `Camp year ${year} is active in the source, but camp year ${detail.activeYear} is already active here. Nothing changed. Finalize camp year ${detail.activeYear} in the camp's portal under Settings > Camp Years, which does not start the next year, then finalize ${year} here again.`;
    case "year_event_unmapped": {
      const why = detail.eventReason ? ` (${detail.eventReason})` : "";
      return `Camp year ${year} has no mapped event to verify against${why}. Nothing changed. Resolve the year's event, then finalize.`;
    }
  }
}

/** The consequence for one table's final rows, stated plainly (22, #2512). */
/**
 * Takes only the fields it prints: the run history passes a table name parsed from a stored summary,
 * which is display text, not a checked `TargetTableName`.
 */
export function excludedLine(t: Pick<ExcludedTable, "count" | "parent"> & { targetTable: string }): string {
  return `${t.count} ${t.targetTable} row(s) were not imported because the event of their ${t.parent} is archived; they will not be imported.`;
}

/**
 * Rows a partial requirement from an earlier version of the importer still holds
 * (`legacy_record`): a re-run does not clear them, so they are named apart (playa-0i3qp.11.139).
 */
export function legacyHeldLine(t: PendingTable): string {
  return `${t.count} ${t.targetTable} row(s) are held by an import record from an earlier version of the importer; re-running the import does not clear them yet.`;
}

/** The pending sentence: ordinary rows to re-run, then each legacy-held table on its own. */
function pendingSentence(year: number, pending: ImportedYearPending): string {
  const legacy = pending.pending.filter((t) => t.reason === "legacy_record");
  const held = (scope: PendingTable["scope"]) =>
    legacy.filter((t) => t.scope === scope).reduce((n, t) => n + t.count, 0);
  const ownCount = pending.yearCount - held("year");
  const orgCount = pending.orgCount - held("org");
  const ordinary =
    ownCount + orgCount > 0
      ? [
          `Camp year ${year} still has ${ownCount} source rows of its own and ${orgCount} org-wide source rows to import. Re-run those tables, then finalize.`,
        ]
      : [`Camp year ${year} cannot be finalized yet.`];
  return [...ordinary, ...legacy.map(legacyHeldLine)].join(" ");
}

/** The excluded lines after a sentence, or the sentence alone when nothing was excluded. */
const withExcluded = (sentence: string, excluded: readonly ExcludedTable[]) =>
  [sentence, ...excluded.map(excludedLine)].join(" ");

/** What the operator reads after a finalize attempt. */
export function finalizeMessage(result: FinalizeYearResult): string {
  switch (result.outcome) {
    case "verified":
      return withExcluded(`Camp year ${result.year} is verified and finalized to its source status.`, result.excluded);
    case "already_verified":
      return `Camp year ${result.year} was already verified. Nothing changed.`;
    case "pending":
      return withExcluded(pendingSentence(result.year, result.pending), result.pending.excluded);
    case "source_status_changed":
      // The import records a year's status once, when it creates the year, so a re-run cannot change it.
      return `Camp year ${result.year} is ${result.source} in the source but was imported as ${result.recorded}. Nothing changed. A re-import keeps the recorded status, so the source status or the import record has to be reconciled before this year can be finalized.`;
    case "source_missing":
      return `Camp year ${result.year} is no longer in the source. Nothing changed.`;
    case "source_unrecorded":
      return `The import did not record which source project camp year ${result.year} came from. Nothing changed. Run the import again from that project, then finalize.`;
    case "requirements_unrecorded":
      return `Camp year ${result.year} was imported before the import recorded which tables it used. Nothing changed. Run the import again, then finalize.`;
    case "requirements_unreadable":
      return `Camp year ${result.year} cannot be checked: a table an import recorded for this organization could not be read. Nothing changed.`;
    case "source_project_mismatch":
      return `Camp year ${result.year} was imported from a different source project than the one connected. Nothing changed. Connect the project it was imported from, then finalize.`;
    case "not_imported":
      return `Camp year ${result.year} was not opened by an import, so there is nothing to finalize here.`;
    case "busy":
      return "An import or finalize is already running for this organization. Try again when it ends.";
    case "lifecycle_refused":
      return refusalMessage(result.year, result.refusal);
    case "lifecycle_conflict":
      return `Camp year ${result.year} could not be completed: ${result.message.replace(/\.?$/, ".")} Nothing changed.`;
    case "lease_lost":
      return `The finalize of camp year ${result.year} lost the organization's import lease: the run was cleared or expired. Nothing changed. Reload this page and try again.`;
    case "source_key_not_service_role":
    case "error":
      return result.error;
  }
}

/**
 * Org > Import: the imported camp years, what each still needs from the source, and Finalize
 * (playa-0i3qp.11.5.13). The list is recomputed from the current source on every load, and again
 * when "Record source project" ends in this console (`useRunActivity`).
 */
export function FinalizeYearsPanel({
  sessionHandle,
  actions,
}: {
  sessionHandle: string;
  actions: FinalizeYearsActions;
}) {
  const [years, setYears] = useState<ImportedYearRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingYear, setPendingYear] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();
  const { originVersion, runEnded } = useRunActivity();

  const load = useCallback(async () => {
    try {
      const result = await actions.listYears({ sessionHandle });
      if (result.ok) {
        setYears(result.years);
        setError(null);
      } else {
        setError(result.error);
      }
    } catch {
      // A failed request (network, or the action threw) must not leave the panel loading forever.
      setError(LOAD_FAILED);
    }
  }, [actions, sessionHandle]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `originVersion` is the reload signal itself.
  useEffect(() => {
    void load();
  }, [load, originVersion]);

  const finalize = (year: number) => {
    setPendingYear(year);
    startTransition(async () => {
      try {
        const result = await actions.finalizeYear({ sessionHandle, year });
        setMessage(finalizeMessage(result));
      } catch {
        setMessage(FINALIZE_FAILED);
      } finally {
        runEnded();
        await load();
        setPendingYear(null);
      }
    });
  };

  return (
    <Card title="Finalize imported years" className="mt-6 shadow-sm">
      <p className="text-base-content/70 text-sm">
        Imported camp years stay planning until you finalize them here. A year can be finalized once every source row of
        that year is imported.
      </p>
      <p className="mt-2 font-medium text-sm text-warning">
        Freeze writes to the source project before you finalize. The check reads each table twice, but a change made
        while it runs can still go unnoticed.
      </p>
      {error ? <div className="alert alert-error mt-4">{error}</div> : null}
      {message ? (
        <div className="alert alert-info mt-4" role="status">
          {message}
        </div>
      ) : null}
      {years === null && !error ? <p className="mt-4 text-base-content/60 text-sm">Loading…</p> : null}
      {years?.length === 0 ? <p className="mt-4 text-base-content/60 text-sm">No imported camp years.</p> : null}
      {years && years.length > 0 ? (
        <div className="mt-4 overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Year</th>
                <th>Status</th>
                <th>Imported as</th>
                <th className="text-right">This year</th>
                <th className="text-right">Org-wide</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {years.map((row) => (
                <YearRow
                  key={row.year}
                  row={row}
                  busy={isPending}
                  finalizing={pendingYear === row.year}
                  onFinalize={() => finalize(row.year)}
                />
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </Card>
  );
}

function YearRow({
  row,
  busy,
  finalizing,
  onFinalize,
}: {
  row: ImportedYearRow;
  busy: boolean;
  finalizing: boolean;
  onFinalize(): void;
}) {
  const note = sourceNote(row);
  const pending = row.pending;
  const ready = pending?.total === 0 && note === null;
  return (
    <>
      <tr>
        <td className="font-mono">{row.year}</td>
        <td>{row.status ?? "missing"}</td>
        <td>{row.recordedStatus}</td>
        <td className="text-right">{pending ? pending.yearCount.toLocaleString() : "—"}</td>
        <td className="text-right">{pending ? pending.orgCount.toLocaleString() : "—"}</td>
        <td className="text-right">
          {row.verified ? (
            <span className="badge badge-success badge-sm">Verified</span>
          ) : (
            <Button size="sm" disabled={!ready || busy} loading={finalizing} onClick={onFinalize}>
              Finalize
            </Button>
          )}
        </td>
      </tr>
      {!row.verified && note ? (
        <tr>
          <td colSpan={6} className="text-warning text-xs">
            {note}
          </td>
        </tr>
      ) : null}
      {!row.verified && pending ? (
        <PendingList title="Pending this year" tables={pending.pending.filter((t) => t.scope === "year")} />
      ) : null}
      {!row.verified && pending ? (
        <PendingList title="Org-wide, blocks every year" tables={pending.pending.filter((t) => t.scope === "org")} />
      ) : null}
      {!row.verified && pending ? <ExcludedList tables={pending.excluded} /> : null}
    </>
  );
}

/** Rows left out as final, not counted as pending: each with its consequence and sample source ids. */
function ExcludedList({ tables }: { tables: readonly ExcludedTable[] }) {
  if (tables.length === 0) return null;
  return (
    <tr>
      <td colSpan={6}>
        <p className="font-semibold text-warning text-xs">Not imported, not counted as pending</p>
        <ul className="text-base-content/70 text-xs">
          {tables.map((t) => (
            <li key={`${t.sourceTable}:${t.targetTable}`}>
              {excludedLine(t)}
              <span className="font-mono text-base-content/50"> {t.sampleIds.join(", ")}</span>
              {t.count > t.sampleIds.length ? "…" : null}
            </li>
          ))}
        </ul>
      </td>
    </tr>
  );
}

/** One scope's pending tables, by name, with sample source ids. */
function PendingList({ title, tables }: { title: string; tables: readonly PendingTable[] }) {
  if (tables.length === 0) return null;
  return (
    <tr>
      <td colSpan={6}>
        <p className="font-semibold text-base-content/70 text-xs">{title}</p>
        <ul className="text-base-content/70 text-xs">
          {tables.map((t) => (
            <li key={`${t.sourceTable}:${t.targetTable}:${t.via}`}>
              <span className="font-mono">{t.via === "main" ? t.targetTable : `${t.targetTable} → ${t.via}`}</span> (
              {t.sourceTable}): {t.count} pending
              {t.reason === "no_year_attribution"
                ? " (no camp year recorded for this table: import it with one)"
                : t.reason === "unresolvable_year"
                  ? " (a recorded mapping writes year twice, so its rows have no single year)"
                  : t.reason === "legacy_record"
                    ? " (held by an import record from an earlier version of the importer; re-running the import does not clear them yet)"
                    : null}
              <span className="font-mono text-base-content/50"> {t.sampleIds.join(", ")}</span>
              {t.count > t.sampleIds.length ? "…" : null}
            </li>
          ))}
        </ul>
      </td>
    </tr>
  );
}
