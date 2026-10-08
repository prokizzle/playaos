"use client";

import { useMemo } from "react";

import { Card } from "@playaos/ui-kit";

import { buildDryRunPreview, summarizeDryRun } from "@/lib/migration-dry-run";
import { getWafflesMigrationReadiness } from "@/lib/waffles-migration-readiness";

import { useMigrationWizard } from "./wizard-context";

const num = (n: number | null): string => (n === null ? "—" : String(n));
const plural = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;

/**
 * The inspect step (PLA-205): a read-only dry-run preview computed from the plan + captured source
 * counts + the plan's validation warnings. Nothing is written here — the operator reviews what will
 * be imported, then continues. The execute slice (PLA-207/835) does the actual write.
 */
export function InspectPanel() {
  const { connection, mappingPlan, sourceSchemas, validation } = useMigrationWizard();

  const rows = useMemo(
    () =>
      mappingPlan && connection && sourceSchemas
        ? buildDryRunPreview(
            mappingPlan,
            sourceSchemas.map((s) => s.name),
            connection.tables,
            validation,
          )
        : [],
    [mappingPlan, connection, sourceSchemas, validation],
  );
  const summary = useMemo(() => summarizeDryRun(rows), [rows]);

  if (!mappingPlan || !connection || !sourceSchemas) {
    return (
      <Card title="Inspect" className="shadow-sm">
        <p className="text-base-content/60 text-sm">Complete the connect and map-fields steps first.</p>
      </Card>
    );
  }

  const readinessIssues = getWafflesMigrationReadiness(mappingPlan, rows);

  // `~` marks the row total as a lower bound when an enabled table's count wasn't captured.
  const rowTotal = `${summary.hasUnknownCounts ? "~" : ""}${summary.totalWillMigrate}`;

  return (
    <Card title="Inspect" className="shadow-sm">
      <p className="text-base-content/70">
        Dry run — nothing is written yet. Review what will be imported, then continue.
      </p>
      <p className="mt-2 text-sm" data-testid="dry-run-summary">
        <span className="font-semibold">
          {plural(summary.tablesMigrating, "table")} ({rowTotal} rows)
        </span>{" "}
        will import; {summary.tablesSkipped} skipped, {summary.unsupportedTables} not supported
        {summary.totalWarnings > 0 ? `, ${plural(summary.totalWarnings, "warning")}` : ""}.
      </p>

      {readinessIssues.length > 0 ? (
        <div className="alert alert-warning mt-4" role="status">
          <div>
            <p className="font-semibold">Waffles cutover needs additional data preservation</p>
            <p>A partial rehearsal can continue. Resolve these gaps before switching production.</p>
            <ul className="list-disc pl-5">
              {readinessIssues.map((issue) => (
                <li key={issue.sourceTable}>
                  {issue.sourceTable} ({issue.sourceRows === null ? "count unknown" : `${issue.sourceRows} rows`}):{" "}
                  {issue.message}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      <div className="mt-4 overflow-x-auto">
        <table className="table-sm table">
          <thead>
            <tr>
              <th>Table</th>
              <th className="text-right">Source rows</th>
              <th className="text-right">Will migrate</th>
              <th className="text-right">Skipped</th>
              <th className="text-right">Warnings</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.sourceTable}->${r.targetTable ?? ""}`}>
                <td>
                  <span className="font-mono text-xs">
                    {r.sourceTable}
                    {r.targetTable ? ` → ${r.targetTable}` : ""}
                  </span>
                  {r.status === "drop" ? (
                    <span className="badge badge-ghost badge-sm ml-2">Not supported in PlayaOS</span>
                  ) : null}
                  {r.status === "skip" ? <span className="badge badge-warning badge-sm ml-2">Disabled</span> : null}
                </td>
                <td className="text-right">{num(r.sourceRows)}</td>
                <td className="text-right">{num(r.willMigrate)}</td>
                <td className="text-right">{num(r.skipped)}</td>
                <td className="text-right">{r.warnings || ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
