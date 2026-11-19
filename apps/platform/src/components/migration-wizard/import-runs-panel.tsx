"use client";

import { useCallback, useEffect, useState, useTransition } from "react";

import { Button, Card } from "@playaos/ui-kit";

import type { ClearRunResult, ListRunsResult } from "@/app/orgs/[orgId]/migration/runs-action";
import { isStuckAt } from "@/lib/migration-run-stuck";
import type { RunHistoryRow } from "@/lib/migration-runs";

import { excludedLine } from "./finalize-years-panel";
import { useRunActivity } from "./run-activity";

export interface ImportRunsActions {
  listRuns(): Promise<ListRunsResult>;
  clearRun(input: { runId: string }): Promise<ClearRunResult>;
}

export const LIST_FAILED = "The run history could not be loaded. Press Refresh to try again.";
export const CLEAR_FAILED =
  "The clear request failed before it returned, so whether the run was cleared is unknown. The history below was reloaded: check the run's status.";

/** What the operator reads after pressing "Clear stuck import". */
export function clearMessage(result: ClearRunResult): string {
  if (!result.ok) return result.error;
  switch (result.outcome) {
    case "cleared":
      return "The stuck run was cleared. You can start the import again.";
    case "not_stuck":
      return "That run is still sending heartbeats, so it was not cleared. Wait for it to finish.";
    case "not_running":
      return "That run had already ended. Nothing changed.";
    case "busy":
      return "An import is writing for this organization right now, so the run could not be checked. Nothing changed. Try again in a moment.";
  }
}

/** What blocked a finalize, from the scalar fields its summary stores (`migration-finalize.ts`). */
function blockingNote(summary: NonNullable<RunHistoryRow["summary"]>): string {
  if (typeof summary.activeYear === "number") return ` (camp year ${summary.activeYear} is active)`;
  if (typeof summary.blockedStatus === "string") return ` (the year is ${summary.blockedStatus})`;
  if (typeof summary.eventReason === "string") return ` (${summary.eventReason.replaceAll("_", " ")})`;
  if (typeof summary.recordedStatus === "string" && typeof summary.sourceStatus === "string")
    return `: imported as ${summary.recordedStatus}, ${summary.sourceStatus} in the source`;
  if (typeof summary.conflict === "string") return `: ${summary.conflict}`;
  return "";
}

/**
 * The tables an import left rows of for a re-run, from `incompleteTables` (`table:reason+reason`,
 * comma-separated), e.g. "fee_assignments (held year)". Empty for a clean run or an older row.
 */
function incompleteTables(summary: NonNullable<RunHistoryRow["summary"]>): string {
  if (typeof summary.incompleteTables !== "string") return "";
  return summary.incompleteTables
    .split(",")
    .filter((entry) => entry !== "")
    .map((entry) => {
      const [table, reasons = ""] = entry.split(":");
      const why = reasons
        .split("+")
        .filter((r) => r !== "")
        .map((r) => r.replaceAll("_", " "));
      return why.length > 0 ? `${table} (${why.join(", ")})` : (table ?? "");
    })
    .join(", ");
}

/**
 * The rows a finalize left out as final, from `excludedTables` (`table:reason:count:parent`,
 * `;`-separated), each in the finalize panel's sentence. An entry that does not parse is skipped, and
 * a summary without the field (older rows, imports) gives none.
 */
function excludedNotes(summary: NonNullable<RunHistoryRow["summary"]>): string[] {
  if (typeof summary.excludedTables !== "string") return [];
  return summary.excludedTables.split(";").flatMap((entry) => {
    const [table, reason, count, parent, ...rest] = entry.split(":");
    const n = Number(count);
    if (!table || !parent || rest.length > 0 || reason !== "parent_event_archived") return [];
    if (!Number.isInteger(n) || n <= 0) return [];
    return [excludedLine({ targetTable: table, parent, count: n })];
  });
}

/** The run's outcome as one short phrase, from its stored summary. */
export function runOutcome(run: RunHistoryRow): string {
  return [incompleteOutcome(run), ...excludedNotes(run.summary ?? {})].join(" ");
}

function incompleteOutcome(run: RunHistoryRow): string {
  const outcome = baseOutcome(run);
  const summary = run.summary ?? {};
  // A finished import that left rows for a re-run must not read as a clean success.
  if (typeof summary.incomplete !== "number" || summary.incomplete <= 0) return outcome;
  const names = incompleteTables(summary);
  const note = `${summary.incomplete} table${summary.incomplete === 1 ? "" : "s"} incomplete${names ? `: ${names}` : ""}`;
  return run.status === "done" ? `Done, ${note}. ${outcome}` : `${outcome}; ${note}`;
}

function baseOutcome(run: RunHistoryRow): string {
  const summary = run.summary ?? {};
  if (typeof summary.cleared_by === "string") return "Cleared by an operator";
  if (summary.action === "record_origin")
    return `Record source project: ${String(summary.outcome).replaceAll("_", " ")}`;
  if (summary.outcome === "budget_exhausted") return `Time limit: ${summary.remaining} table(s) left`;
  if (typeof summary.outcome === "string" && typeof summary.refusal === "string")
    return `${summary.outcome.replaceAll("_", " ")}: ${summary.refusal.replaceAll("_", " ")}${blockingNote(summary)}`;
  if (typeof summary.outcome === "string") return `${summary.outcome.replaceAll("_", " ")}${blockingNote(summary)}`;
  if (typeof summary.error === "string") return `Error: ${summary.error}`;
  if (typeof summary.tables === "number") {
    // A table that errored after writing its own rows: its inserted rows are in the count, so say so.
    const partial =
      typeof summary.partialTables === "string" && summary.partialTables !== ""
        ? ` (${summary.partialTables.split(",").join(", ")} wrote rows before failing)`
        : "";
    return `${summary.inserted ?? 0} inserted, ${summary.errors ?? 0} table errors${partial}`;
  }
  return run.status === "running" ? "In progress" : "";
}

const when = (value: string): string => new Date(value).toLocaleString();

/**
 * Org > Import run history (playa-0i3qp.11.5.13 PR 2b): the org's recent imports and finalizes, and
 * "Clear stuck import" for a running row whose heartbeat stopped. It reloads on Refresh and whenever
 * the console's import, finalize or origin record ends (`useRunActivity`); a row is stuck against the
 * server's clock read with the list.
 */
export function ImportRunsPanel({ actions }: { actions: ImportRunsActions }) {
  const { version } = useRunActivity();
  const [history, setHistory] = useState<{ runs: RunHistoryRow[]; nowMs: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [clearing, setClearing] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const load = useCallback(async () => {
    try {
      const result = await actions.listRuns();
      if (result.ok) {
        setHistory({ runs: result.runs, nowMs: Date.parse(result.now) });
        setError(null);
      } else {
        setError(result.error);
      }
    } catch {
      // A failed request must not leave the card loading forever.
      setError(LIST_FAILED);
    }
  }, [actions]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the reload signal itself.
  useEffect(() => {
    void load();
  }, [load, version]);

  const refresh = () => startTransition(load);

  const clear = (runId: string) => {
    setClearing(runId);
    startTransition(async () => {
      try {
        setMessage(clearMessage(await actions.clearRun({ runId })));
      } catch {
        setMessage(CLEAR_FAILED);
      } finally {
        await load();
        setClearing(null);
      }
    });
  };

  const runs = history?.runs ?? null;
  return (
    <Card
      title="Import runs"
      className="mt-6 shadow-sm"
      actions={
        <Button size="sm" variant="ghost" onClick={refresh} disabled={isPending}>
          Refresh
        </Button>
      }
    >
      {error ? <div className="alert alert-error">{error}</div> : null}
      {message ? (
        <div className="alert alert-info" role="status">
          {message}
        </div>
      ) : null}
      {runs === null && !error ? <p className="text-base-content/60 text-sm">Loading…</p> : null}
      {runs?.length === 0 ? (
        <p className="text-base-content/60 text-sm">No import has run for this organization.</p>
      ) : null}
      {history && history.runs.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Started</th>
                <th>Kind</th>
                <th>Holder</th>
                <th>Status</th>
                <th>Outcome</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {history.runs.map((run) => {
                const stuck = isStuckAt(run, history.nowMs);
                return (
                  <tr key={run.id}>
                    <td>{when(run.startedAt)}</td>
                    <td>{run.kind === "finalize" ? `Finalize ${run.year}` : "Import"}</td>
                    {/* The platform user id the lease records; the list carries no name to show. */}
                    <td className="font-mono text-xs">{run.holder}</td>
                    <td>{stuck ? "stuck" : run.status}</td>
                    <td className="text-base-content/70 text-sm">{runOutcome(run)}</td>
                    <td className="text-right">
                      {stuck ? (
                        <Button
                          size="sm"
                          disabled={isPending}
                          loading={clearing === run.id}
                          onClick={() => clear(run.id)}
                        >
                          Clear stuck import
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </Card>
  );
}
