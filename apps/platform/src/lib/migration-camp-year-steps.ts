/**
 * When the runner may write and complete imported camp years (playa-0i3qp.11.5.16).
 *
 * - Rows wait for applications. A camp-year row's created participation takes its status from the
 *   member's application decision. Written before applications land, it would become
 *   `legacy_unknown`, be mapped, and never be revisited by a later applications retry. So the
 *   camp-year table runs only once applications finished `done`, in this run or in an earlier one
 *   (recorded under {@link COMPLETED_TABLES_KEY}). Until then its rows stay unmapped for a later run.
 * - Completion comes last. Completing a finalized year archives its event, and an archived event
 *   refuses every later event-scoped write (givebutter widgets, shifts, documents). So the runner
 *   completes the provisioned years after every table ran, and only when every enabled table is
 *   known complete (in this run or an earlier one), none failed now, and the run was not cancelled. A run that stops short leaves the years planning for the next run,
 *   which completes them from the durable intent record.
 */

import type { MappingPlan } from "./migration-mapping-types";
import type { RunnerPorts, TableResult } from "./migration-runner";

/** Id-map key recording, per target table, that it once finished with status `done` (sourceUuid = table). */
export const COMPLETED_TABLES_KEY = "migration:completed_tables";

export const APPLICATIONS_PENDING_MESSAGE =
  "Camp year rows were not imported: applications have not finished importing, and a participation's status comes from the member's application. Re-run applications, then camp years.";

/** Record that `table` finished `done`, so a later run that skips it still knows. */
export async function recordCompletedTable(ports: RunnerPorts, table: string, orgId: string): Promise<void> {
  await ports.recordMappings(COMPLETED_TABLES_KEY, [{ sourceUuid: table, targetId: orgId }]);
}

/**
 * Why the camp-year table must wait, or null when it may run. A plan with no enabled applications
 * mapping imports no applications, so there is nothing to wait for.
 */
export async function campYearsWaitReason(
  plan: MappingPlan,
  results: readonly TableResult[],
  ports: RunnerPorts,
): Promise<string | null> {
  if (!plan.tables.some((t) => t.targetTable === "applications" && t.enabled)) return null;
  const thisRun = results.find((t) => t.targetTable === "applications");
  if (thisRun) return thisRun.status === "done" ? null : APPLICATIONS_PENDING_MESSAGE;
  const completed = await ports.loadLookup(COMPLETED_TABLES_KEY);
  return completed.has("applications") ? null : APPLICATIONS_PENDING_MESSAGE;
}

/**
 * The warning when completion is held back, or null when the run may complete its years.
 *
 * "No table failed in this run" is not enough: a retry scoped with `only` never runs the tables it
 * leaves out, and one of them may have stopped part-way in an earlier run (playa-0i3qp.11.5.16).
 * Completing then would archive the year's event with that table's rows still unimported, and an
 * archived event refuses them for good. So every enabled table must be known complete, in this run
 * or recorded under {@link COMPLETED_TABLES_KEY} by an earlier one, and none may have failed now.
 */
export async function completionHoldReason(
  plan: MappingPlan,
  results: readonly TableResult[],
  aborted: boolean,
  ports: RunnerPorts,
): Promise<string | null> {
  if (aborted) return "Imported camp years stay planning: the run was cancelled. The next run completes them.";
  const failed = results.filter((t) => t.status === "error").map((t) => t.targetTable);
  if (failed.length > 0) {
    return `Imported camp years stay planning until every table imports (failed: ${failed.join(", ")}). The next run completes them.`;
  }
  const doneNow = new Set(results.filter((t) => t.status === "done").map((t) => t.targetTable));
  const completed = await ports.loadLookup(COMPLETED_TABLES_KEY);
  const pending = plan.tables
    .filter((t) => t.enabled && !doneNow.has(t.targetTable) && !completed.has(t.targetTable))
    .map((t) => t.targetTable);
  if (pending.length === 0) return null;
  return `Imported camp years stay planning until every table imports (not yet imported: ${pending.join(", ")}). Re-run them to complete the years.`;
}
