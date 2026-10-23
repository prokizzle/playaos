import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

type Client = Pick<SupabaseClient<Database>, "from">;

/**
 * Shared error message surfaced to admins when a "Mark Used" click loses the
 * race against the Givebutter webhook. Imported by both the server action
 * (used in the redirect URL) and the page (used in the disabled-button title)
 * so the two never drift.
 */
export const NO_SUCCEEDED_PAYMENT_MESSAGE =
  "Member has no succeeded payment yet — wait for the Givebutter payment to be recorded before marking the scholarship used.";

/**
 * True when the user has at least one row in `payments` with status 'succeeded'.
 * Limited to 1 row server-side; safe to call on the hot path.
 *
 * Throws on query failure (RLS denial, network) so callers can distinguish
 * "definitely no succeeded payment" from "couldn't tell" — the latter would
 * silently disable downstream gates if treated as `false`.
 */
export async function hasSucceededPayment(supabase: Client, userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("payments")
    .select("id")
    .eq("user_id", userId)
    .eq("payment_status", "succeeded")
    .limit(1);
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

/**
 * Returns the subset of `userIds` that have at least one succeeded payment.
 * One round-trip; pre-filtered by `userIds`. Empty input → empty result.
 *
 * Throws on query failure rather than returning an empty Set — silently
 * returning empty would disable "Mark Used" for everyone and hide the
 * underlying issue.
 */
export async function usersWithSucceededPayment(supabase: Client, userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const { data, error } = await supabase
    .from("payments")
    .select("user_id")
    .in("user_id", userIds)
    .eq("payment_status", "succeeded");
  if (error) throw error;
  const result = new Set<string>();
  for (const row of data ?? []) {
    if (row.user_id) result.add(row.user_id);
  }
  return result;
}

/**
 * UI-facing message rendered as a warning banner when the page-level lookup
 * cannot complete. Distinct from `NO_SUCCEEDED_PAYMENT_MESSAGE` (which means
 * "we know you have no payment") — this means "we couldn't tell, refresh."
 */
export const PAYMENT_LOOKUP_DEGRADED_MESSAGE =
  'Couldn\'t verify payment status. "Mark Used" is disabled until refresh; the action will recheck on submit.';

export interface SucceededPaymentLookupResult {
  /** Users known to have at least one succeeded payment. Empty on lookup failure. */
  users: Set<string>;
  /** Non-null when the lookup failed; render as a warning banner. */
  errorMessage: string | null;
  /** The original error on failure, or null on success. Callers log with their own action context. */
  error: unknown | null;
}

/**
 * Wraps `usersWithSucceededPayment` with a "degrade gracefully" contract for
 * page-level use: on success returns the populated Set, on failure returns
 * an empty Set + a banner message + the captured error (so the caller can
 * log it with its own action context).
 *
 * Lives here instead of inline in the page so the failure-handling logic
 * stays unit-testable without spinning up a full server-component renderer.
 */
export async function tryUsersWithSucceededPayment(
  supabase: Client,
  userIds: string[],
): Promise<SucceededPaymentLookupResult> {
  try {
    return { users: await usersWithSucceededPayment(supabase, userIds), errorMessage: null, error: null };
  } catch (error) {
    return { users: new Set(), errorMessage: PAYMENT_LOOKUP_DEGRADED_MESSAGE, error };
  }
}
