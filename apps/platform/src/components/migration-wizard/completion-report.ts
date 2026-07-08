import type { ExecuteState } from "./wizard-context";

/** Structured completion report generated after a successful migration. */
export interface CompletionReport {
  orgName: string;
  generatedAt: string;
  tables: {
    targetTable: string;
    sourceTable: string;
    status: "done" | "error";
    read: number;
    inserted: number;
    skipped: number;
    error?: string;
  }[];
  totals: {
    tables: number;
    done: number;
    error: number;
    read: number;
    inserted: number;
    skipped: number;
  };
}

/**
 * Build a structured completion report from the execute step's final state.
 * Returns null when the execute state isn't ready (still running or no tables).
 */
export function generateCompletionReport(execute: ExecuteState | null, orgName: string): CompletionReport | null {
  if (execute?.status !== "done" || execute.tables.length === 0) return null;

  const tables = execute.tables.map((t) => ({
    targetTable: t.targetTable,
    sourceTable: t.sourceTable,
    status: t.status === "error" ? ("error" as const) : ("done" as const),
    read: t.read,
    inserted: t.inserted,
    skipped: t.skipped,
    error: t.error,
  }));

  const totals = {
    tables: tables.length,
    done: tables.filter((t) => t.status === "done").length,
    error: tables.filter((t) => t.status === "error").length,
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
