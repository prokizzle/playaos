import type { IncompleteReason } from "@/lib/migration-runner";

import type { ExecuteState, ExecuteTable } from "./wizard-context";

/** A table's terminal status in the report: `incomplete` left rows for a re-run. */
export type ReportTableStatus = "done" | "incomplete" | "error";

/** Structured completion report generated once the execute step has finished. */
export interface CompletionReport {
  orgName: string;
  generatedAt: string;
  tables: {
    targetTable: string;
    sourceTable: string;
    status: ReportTableStatus;
    read: number;
    inserted: number;
    skipped: number;
    error?: string;
    /** Why an incomplete table left rows for a re-run: reason codes, and one line per group. */
    incompleteReasons?: IncompleteReason[];
    unfinished?: string[];
  }[];
  totals: {
    tables: number;
    done: number;
    incomplete: number;
    error: number;
    read: number;
    inserted: number;
    skipped: number;
  };
}

/** The line for a table the run never finished (an aborted or stopped run), which a re-run picks up. */
export const NOT_FINISHED_LINE = "The table did not finish in this run. Re-run it to import its rows.";

/**
 * A table's real terminal status. A table still pending or running when the run ended has work left,
 * so it is `incomplete`, never `done`.
 */
function reportStatus(status: ExecuteTable["status"]): ReportTableStatus {
  if (status === "done" || status === "error") return status;
  return "incomplete";
}

function reportTable(t: ExecuteTable): CompletionReport["tables"][number] {
  const status = reportStatus(t.status);
  const notFinished = t.status === "pending" || t.status === "running";
  const unfinished = notFinished ? [...(t.unfinished ?? []), NOT_FINISHED_LINE] : t.unfinished;
  return {
    targetTable: t.targetTable,
    sourceTable: t.sourceTable,
    status,
    read: t.read,
    inserted: t.inserted,
    skipped: t.skipped,
    ...(t.error ? { error: t.error } : {}),
    ...(t.incompleteReasons?.length ? { incompleteReasons: t.incompleteReasons } : {}),
    ...(unfinished?.length ? { unfinished } : {}),
  };
}

/**
 * Build a structured completion report from the execute step's final state.
 * Returns null when the execute state isn't ready (still running or no tables).
 */
export function generateCompletionReport(execute: ExecuteState | null, orgName: string): CompletionReport | null {
  if (execute?.status !== "done" || execute.tables.length === 0) return null;

  const tables = execute.tables.map(reportTable);
  const count = (status: ReportTableStatus) => tables.filter((t) => t.status === status).length;
  const totals = {
    tables: tables.length,
    done: count("done"),
    incomplete: count("incomplete"),
    error: count("error"),
    read: tables.reduce((sum, t) => sum + t.read, 0),
    inserted: tables.reduce((sum, t) => sum + t.inserted, 0),
    skipped: tables.reduce((sum, t) => sum + t.skipped, 0),
  };

  return { orgName, generatedAt: new Date().toISOString(), tables, totals };
}

/** Trigger a browser download of the completion report as a JSON file. */
export function downloadCompletionReport(report: CompletionReport): void {
  const json = JSON.stringify(report, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `migration-report-${report.orgName}-${report.generatedAt.slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
