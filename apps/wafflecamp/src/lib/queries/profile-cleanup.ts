import type { SupabaseClient } from "@supabase/supabase-js";

import { logError, logWarning } from "@/lib/errors/logger";

/**
 * Postgres / PostgREST error codes that mean "the target table or column does not
 * exist in this database" rather than a genuine cleanup failure:
 * - PGRST205: table not found in the schema cache
 * - 42P01:    undefined table
 * - PGRST204 / 42703: column not found / undefined column
 *
 * When a referenced table/column is missing there are no rows to clean up, so the
 * operation is a safe no-op. This happens on schema drift — a preview branch behind
 * on migrations, or a stale entry in the FK lists below after a table/column was
 * renamed or dropped. We log these at warning level (Axiom only) instead of paging
 * Sentry. See WAFFLES-ADMIN-87, a recurring FK-cleanup-noise issue.
 */
const BENIGN_SCHEMA_ERROR_CODES = new Set(["PGRST205", "PGRST204", "42P01", "42703"]);

function isBenignSchemaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && BENIGN_SCHEMA_ERROR_CODES.has(code);
}

/**
 * Report an FK-cleanup failure. Missing-table/column errors (schema drift) are a
 * benign no-op and log at warning level; everything else is a real error → Sentry.
 */
function reportFkCleanupError(error: unknown, context: string, table: string, column: string): void {
  const ctx = { action: `${context}.fkCleanup`, extra: { table, column } };
  if (isBenignSchemaError(error)) {
    const message = (error as { message?: string }).message ?? "missing table or column";
    logWarning(`Skipped FK cleanup — ${message}`, ctx);
    return;
  }
  logError(error, ctx);
}

/**
 * Tables with NO ACTION FK constraints referencing profiles(id).
 * Must be cleaned up before auth.users deletion (which cascades to profiles).
 *
 * IMPORTANT: When adding new FK references to profiles, add them here.
 * This is the single source of truth — used by all deletion code paths.
 * The edge function (supabase/functions/delete-account/index.ts) maintains
 * its own copy since it can't import from src/.
 */

/** Ownership rows: delete when the user is deleted */
export const PROFILE_FK_DELETE = [
  { table: "dismissed_duplicates", column: "dismissed_by" },
  { table: "account_merge_logs", column: "primary_profile_id" },
  { table: "account_merge_logs", column: "merged_by" },
  { table: "email_broadcast_recipients", column: "user_id" },
  { table: "email_filter_presets", column: "created_by" },
  // admin_google_tokens has ON DELETE RESTRICT → profiles; must be deleted before
  // auth.users deletion cascades to profiles. Note: this only removes the DB row;
  // call revokeAllScopes() first if Google-side revocation is required.
  { table: "admin_google_tokens", column: "user_id" },
] as const;

/** Attribution/audit columns: set null to preserve the record */
export const PROFILE_FK_NULLIFY = [
  { table: "applications", column: "assigned_interviewer_id" },
  { table: "dues_payments", column: "paid_by_user_id" },
  { table: "meetings", column: "created_by" },
  { table: "bike_inventory", column: "current_renter_id" },
  { table: "bike_inventory", column: "owner_id" },
  { table: "bike_rentals", column: "checked_out_by" },
  { table: "bike_rentals", column: "returned_to" },
  { table: "menu_items", column: "created_by" },
  { table: "inventory_audit_logs", column: "audited_by" },
] as const;

/**
 * Clean up all NO ACTION FK references for the given profile IDs.
 * Logs errors but does not throw — the caller should still attempt
 * auth.users deletion so partial cleanup doesn't leave orphaned auth users.
 */
export async function cleanupProfileForeignKeys(
  supabase: SupabaseClient,
  profileIds: string[],
  context: string,
): Promise<void> {
  await Promise.all([
    ...PROFILE_FK_DELETE.map(async ({ table, column }) => {
      const { error } = await supabase
        .from(table as never)
        .delete()
        .in(column, profileIds);
      if (error) {
        reportFkCleanupError(error, context, table, column);
      }
    }),
    ...PROFILE_FK_NULLIFY.map(async ({ table, column }) => {
      const { error } = await supabase
        .from(table as never)
        .update({ [column]: null } as never)
        .in(column, profileIds);
      if (error) {
        reportFkCleanupError(error, context, table, column);
      }
    }),
  ]);
}
