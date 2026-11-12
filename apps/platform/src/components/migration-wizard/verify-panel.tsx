"use client";

import { Button, Card } from "@playaos/ui-kit";

import { downloadCompletionReport, generateCompletionReport } from "./completion-report";
import { type FinalizeYearsActions, FinalizeYearsPanel } from "./finalize-years-panel";
import { useMigrationWizard } from "./wizard-context";

/**
 * The verify step (PLA-208): post-execution summary. Shows per-table import counts
 * and offers a downloadable completion report. The operator reviews the results and
 * clicks "Complete" to confirm the migration is done.
 */
export function VerifyPanel({ orgName, finalizeActions }: { orgName: string; finalizeActions?: FinalizeYearsActions }) {
  const { execute, connection } = useMigrationWizard();
  const finalize =
    finalizeActions && connection ? (
      <FinalizeYearsPanel sessionHandle={connection.sessionHandle} actions={finalizeActions} />
    ) : null;
  return (
    <>
      <VerifySummary orgName={orgName} execute={execute} />
      {finalize}
    </>
  );
}

function VerifySummary({
  orgName,
  execute,
}: {
  orgName: string;
  execute: ReturnType<typeof useMigrationWizard>["execute"];
}) {
  const report = generateCompletionReport(execute, orgName);

  if (!report) {
    return (
      <Card title="Verify" className="shadow-sm">
        <p className="text-base-content/60 text-sm">Complete the execute step first to see the verification summary.</p>
      </Card>
    );
  }

  return (
    <Card title="Verify" className="shadow-sm">
      <p className="text-base-content/70">
        Migration complete. Review the imported data below, then download the report for your records.
      </p>

      {/* Summary banner */}
      {report.totals.error === 0 ? (
        <div className="alert alert-success mt-4">
          <span>
            All {report.totals.done} tables imported successfully — {report.totals.inserted.toLocaleString()} rows
            written.
          </span>
        </div>
      ) : (
        <div className="alert alert-warning mt-4">
          <span>
            {report.totals.done} tables imported ({report.totals.inserted.toLocaleString()} rows), {report.totals.error}{" "}
            table{report.totals.error !== 1 ? "s" : ""} with errors.
          </span>
        </div>
      )}

      {/* Per-table detail */}
      <div className="mt-4 overflow-x-auto">
        <table className="table-sm table">
          <thead>
            <tr>
              <th>Target table</th>
              <th>Source table</th>
              <th className="text-right">Read</th>
              <th className="text-right">Inserted</th>
              <th className="text-right">Skipped</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {report.tables.map((t) => (
              <tr key={`${t.sourceTable}->${t.targetTable}`}>
                <td className="font-mono text-xs">{t.targetTable}</td>
                <td className="font-mono text-base-content/60 text-xs">{t.sourceTable}</td>
                <td className="text-right">{t.read.toLocaleString()}</td>
                <td className="text-right">{t.inserted.toLocaleString()}</td>
                <td className="text-right">{t.skipped.toLocaleString()}</td>
                <td>
                  {t.status === "done" ? (
                    <span className="badge badge-success badge-sm">Done</span>
                  ) : (
                    <span className="badge badge-error badge-sm" title={t.error}>
                      Error
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={2}>Totals</th>
              <th className="text-right">{report.totals.read.toLocaleString()}</th>
              <th className="text-right">{report.totals.inserted.toLocaleString()}</th>
              <th className="text-right">{report.totals.skipped.toLocaleString()}</th>
              <th>
                {report.totals.done}/{report.totals.tables}
              </th>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Error detail rows */}
      {report.tables.filter((t) => t.error).length > 0 && (
        <div className="mt-4">
          <h3 className="font-semibold text-sm">Errors</h3>
          <ul className="mt-1 list-disc pl-5 text-error text-sm">
            {report.tables
              .filter((t) => t.error)
              .map((t) => (
                <li key={`${t.sourceTable}->${t.targetTable}`}>
                  <span className="font-mono text-xs">{t.targetTable}</span>: {t.error}
                </li>
              ))}
          </ul>
        </div>
      )}

      <div className="mt-6">
        <Button type="button" variant="secondary" onClick={() => downloadCompletionReport(report)}>
          Download Report
        </Button>
      </div>
    </Card>
  );
}
