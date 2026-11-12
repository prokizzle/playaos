"use client";

import { Button, Card } from "@playaos/ui-kit";

import type { TargetTableName } from "@/lib/migration-mapping-types";

import { type RecordOrigin, RecordOriginSection } from "./record-origin-section";
import { useRunActivity } from "./run-activity";
import { useMigrationExecute } from "./use-migration-execute";
import { type ExecuteTable, useMigrationWizard } from "./wizard-context";

interface ExecutePanelProps {
  /** The SSE execute endpoint for this org, bound on the server (`/api/orgs/{orgId}/migration/execute`). */
  executeUrl: string;
  /** "Record source project", offered when the run failed because the org's origin is unrecorded. */
  recordOrigin?: RecordOrigin;
}

const STATUS_BADGE: Record<ExecuteTable["status"], { label: string; className: string }> = {
  pending: { label: "Pending", className: "badge-ghost" },
  running: { label: "Running", className: "badge-info" },
  done: { label: "Done", className: "badge-success" },
  error: { label: "Error", className: "badge-error" },
};

const num = (n: number): string => n.toLocaleString();

/**
 * The execute step (PLA-838 / 207c): runs the migration via the SSE route and renders live per-table
 * progress (pending→running→done/error) with row counts and error samples. When the run finishes with
 * failed tables, the operator can re-run just those — already-imported rows are skipped, so it's safe.
 */
export function ExecutePanel({ executeUrl, recordOrigin }: ExecutePanelProps) {
  const { connection, mappingPlan, execute, applyExecuteEvent } = useMigrationWizard();
  const { runEnded, originRecorded } = useRunActivity();
  // applyExecuteEvent is already a stable useCallback from the wizard context.
  const { run, isRunning } = useMigrationExecute(executeUrl, applyExecuteEvent);

  if (!connection || !mappingPlan) {
    return (
      <Card title="Execute" className="shadow-sm">
        <p className="text-base-content/60 text-sm">Complete the connect and map-fields steps first.</p>
      </Card>
    );
  }

  const handleRun = (only?: TargetTableName[]): void => {
    // The run's row ends with the stream, so the run history reloads then.
    void run({ sessionHandle: connection.sessionHandle, plan: mappingPlan, only }).finally(runEnded);
  };

  const tables = execute?.tables ?? [];
  // "Not done" = failed OR never finished (pending/running after an aborted run). Both need a re-run,
  // and their presence means the run did not fully succeed — so we can't show the success message.
  const notDone = tables.filter((t) => t.status !== "done");
  const done = execute?.status === "done";

  return (
    <Card title="Execute" className="shadow-sm">
      <p className="text-base-content/70">
        Run the migration. Profiles import first, then the tables that depend on them. Re-running is safe —
        already-imported rows are skipped.
      </p>

      {execute === null ? (
        <Button type="button" variant="primary" className="mt-4" onClick={() => handleRun()} disabled={isRunning}>
          {isRunning ? "Starting…" : "Run migration"}
        </Button>
      ) : null}

      {execute?.authProvision ? (
        <p className="mt-4 text-sm" data-testid="execute-auth-provision">
          {execute.authProvision.provisioned === undefined
            ? `Provisioning ${num(execute.authProvision.count)} member sign-in account${execute.authProvision.count === 1 ? "" : "s"}…`
            : `Provisioned ${num(execute.authProvision.provisioned)} of ${num(execute.authProvision.count)} member sign-in account${execute.authProvision.count === 1 ? "" : "s"}.`}
        </p>
      ) : null}

      {execute ? (
        <div className="mt-4 overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Table</th>
                <th>Status</th>
                <th className="text-right">Read</th>
                <th className="text-right">Inserted</th>
                <th className="text-right">Skipped</th>
              </tr>
            </thead>
            <tbody>
              {tables.map((t) => {
                // Rows we tried to insert but the DB skipped on a PK conflict (target already existed
                // and isn't ours) — surfaced so a partial import isn't mistaken for a clean one.
                const conflicts = Math.max(0, t.read - t.skipped - t.inserted);
                return (
                  <tr key={`${t.sourceTable}->${t.targetTable}`} data-testid={`execute-row-${t.targetTable}`}>
                    <td className="font-mono text-xs">
                      {t.sourceTable} → {t.targetTable}
                      {t.status === "done" && conflicts > 0 ? (
                        <span
                          className="mt-1 block text-warning text-xs"
                          data-testid={`execute-conflicts-${t.targetTable}`}
                        >
                          {num(conflicts)} already existed (not overwritten)
                        </span>
                      ) : null}
                      {t.status === "done"
                        ? t.warnings?.map((warning) => (
                            <span
                              key={warning}
                              className="mt-1 block text-warning text-xs"
                              data-testid={`execute-warning-${t.targetTable}`}
                            >
                              {warning}
                            </span>
                          ))
                        : null}
                    </td>
                    <td>
                      <span className={`badge badge-sm ${STATUS_BADGE[t.status].className}`}>
                        {STATUS_BADGE[t.status].label}
                      </span>
                      {t.status === "error" && t.error ? (
                        <span className="mt-1 block text-error text-xs">{t.error}</span>
                      ) : null}
                    </td>
                    <td className="text-right tabular-nums">{t.status === "done" ? num(t.read) : "—"}</td>
                    <td className="text-right tabular-nums">{t.status === "done" ? num(t.inserted) : "—"}</td>
                    <td className="text-right tabular-nums">{t.status === "done" ? num(t.skipped) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {execute?.warnings?.length ? (
        <ul className="mt-3 space-y-1 text-sm text-warning" data-testid="execute-run-warnings">
          {execute.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}

      {execute?.error ? (
        <p className="mt-3 text-error text-sm" role="alert">
          {execute.error}
        </p>
      ) : null}

      {execute?.errorReason === "origin_unrecorded" && recordOrigin ? (
        <RecordOriginSection
          sessionHandle={connection.sessionHandle}
          recordOrigin={recordOrigin}
          onRecorded={originRecorded}
        />
      ) : null}

      {done ? (
        execute?.error ? (
          // A fatal run failure (no per-table results to re-run) — offer a full retry.
          <Button type="button" variant="primary" className="mt-4" onClick={() => handleRun()} disabled={isRunning}>
            {isRunning ? "Retrying…" : "Try again"}
          </Button>
        ) : notDone.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="primary"
              onClick={() => handleRun(notDone.map((t) => t.targetTable))}
              disabled={isRunning}
            >
              {isRunning ? "Re-running…" : `Re-run incomplete (${notDone.length})`}
            </Button>
            <span className="text-base-content/60 text-sm" data-testid="execute-summary">
              {notDone.length} of {tables.length} tables did not import.
            </span>
          </div>
        ) : (
          <p className="mt-4 text-sm" data-testid="execute-summary">
            All {tables.length} tables imported. Continue to verify.
          </p>
        )
      ) : null}
    </Card>
  );
}
