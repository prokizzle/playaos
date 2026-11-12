import { SettingsError } from "./admin";

/**
 * Why `completeImportedCampYear` refused an imported year, naming the prerequisite that blocks it
 * (playa-0i3qp.11.5.13 PR 2b). The operator finalize shows it, so an operator can see what to fix
 * instead of a generic retry.
 * - `year_missing`: the org has no camp_years row for the year.
 * - `year_not_completable`: the year is in a status completion never moves (`status`).
 * - `another_year_active`: the source year is active, and `activeYear` already is.
 * - `year_event_unmapped`: the year has no event to verify against; `eventReason` is the mapping's
 *   blocking reason, or null when the year has no mapping at all.
 */
export type ImportedYearCompletionRefusal =
  | { refusal: "year_missing" }
  | { refusal: "year_not_completable"; status: string }
  | { refusal: "another_year_active"; activeYear: number }
  | { refusal: "year_event_unmapped"; eventReason: string | null };

/**
 * A refused completion. It is a {@link SettingsError}, so it still rolls the lifecycle transaction
 * back and any caller mapping settings errors keeps working, and it carries the named refusal.
 */
export class ImportedYearCompletionError extends SettingsError {
  constructor(
    readonly year: number,
    readonly detail: ImportedYearCompletionRefusal,
    message: string,
  ) {
    super(detail.refusal === "year_missing" ? "not_found" : "conflict", message);
    this.name = "ImportedYearCompletionError";
  }
}
