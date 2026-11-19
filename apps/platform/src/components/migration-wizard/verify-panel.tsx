"use client";

import { Button, Card } from "@playaos/ui-kit";

import {
  type CompletionReport,
  downloadCompletionReport,
  generateCompletionReport,
  type ReportTableStatus,
} from "./completion-report";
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
        The import finished. Review the imported data below, then download the report for your records.
      </p>

      <SummaryBanner totals={report.totals} />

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
                  <StatusBadge status={t.status} title={t.error} />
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

      {/* Incomplete detail: each table's reason codes and the lines a re-run clears */}
      {report.tables.some((t) => t.status === "incomplete") && (
        <div className="mt-4" data-testid="verify-incomplete">
          <h3 className="font-semibold text-sm">Work left for a re-run</h3>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {report.tables
              .filter((t) => t.status === "incomplete")
              .map((t) => (
                <li key={`${t.sourceTable}->${t.targetTable}`}>
                  <span className="font-mono text-xs">{t.targetTable}</span>
                  {t.incompleteReasons?.length ? ` (${t.incompleteReasons.join(", ").replaceAll("_", " ")})` : ""}
                  {t.unfinished?.length ? (
                    <ul className="list-disc pl-5 text-base-content/70">
                      {t.unfinished.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
          </ul>
        </div>
      )}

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

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Success only when every table is done. Errors warn; tables with work left get a neutral banner,
 * since "Re-run incomplete" on the execute step picks them up.
 */
function SummaryBanner({ totals }: { totals: CompletionReport["totals"] }) {
  const rows = `${totals.inserted.toLocaleString()} rows written`;
  if (totals.done === totals.tables) {
    return (
      <div className="alert alert-success mt-4" data-testid="verify-banner-success">
        <span>
          All {totals.done} tables imported successfully — {rows}.
        </span>
      </div>
    );
  }
  const left =
    totals.incomplete > 0
      ? ` ${plural(totals.incomplete, "table")} ${totals.incomplete === 1 ? "has" : "have"} work left; "Re-run incomplete" on the Execute step picks ${totals.incomplete === 1 ? "it" : "them"} up.`
      : "";
  if (totals.error > 0) {
    return (
      <div className="alert alert-warning mt-4" data-testid="verify-banner-error">
        <span>
          {totals.done} tables imported ({rows}), {plural(totals.error, "table")} with errors.{left}
        </span>
      </div>
    );
  }
  return (
    <div className="alert alert-info mt-4" data-testid="verify-banner-incomplete">
      <span>
        {totals.done} of {totals.tables} tables imported completely ({rows}).{left}
      </span>
    </div>
  );
}

const BADGES: Record<ReportTableStatus, { label: string; className: string }> = {
  done: { label: "Done", className: "badge-success" },
  incomplete: { label: "Incomplete", className: "badge-warning" },
  error: { label: "Error", className: "badge-error" },
};

function StatusBadge({ status, title }: { status: ReportTableStatus; title?: string }) {
  const badge = BADGES[status];
  return (
    <span className={`badge badge-sm ${badge.className}`} title={title}>
      {badge.label}
    </span>
  );
}
