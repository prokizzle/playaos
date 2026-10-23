import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

type Client = Pick<SupabaseClient<Database>, "from">;

/**
 * An in-flight payment the member has made that has not yet settled.
 *
 * Givebutter reports delayed payment methods (ACH bank transfers) as `pending`
 * until they clear — days later — and sends no webhook when they settle. Dues
 * status gates on `succeeded`, so without surfacing this the member sees themselves
 * as unpaid and may pay again. Reconciliation flips the row to `succeeded` once it
 * settles, which clears this state.
 */
export interface MemberPendingPayment {
  hasPending: boolean;
  /** Sum of all pending payment amounts for the current year. */
  amount: number;
  /** Payment method of the oldest pending payment (e.g. "ach"), or null. */
  paymentMethod: string | null;
  /** ISO timestamp of the oldest pending payment, or null when none. */
  oldestPendingAt: string | null;
}

export const NO_PENDING_PAYMENT: MemberPendingPayment = {
  hasPending: false,
  amount: 0,
  paymentMethod: null,
  oldestPendingAt: null,
};

interface PendingPaymentRow {
  amount: number | string;
  payment_method: string | null;
  payment_date: string | null;
}

/**
 * Return any pending (unsettled) payments the member has made this year.
 *
 * Scoped to `user_id` (the payer) so it reflects "I paid and it hasn't cleared",
 * which is the case that drives accidental double-payments.
 */
export async function getMemberPendingPayment(
  supabase: Client,
  userId: string,
): Promise<{ data: MemberPendingPayment; error: PostgrestError | null }> {
  const year = new Date().getFullYear();

  const { data, error } = await supabase
    .from("payments")
    .select("amount, payment_method, payment_date")
    .eq("user_id", userId)
    .eq("payment_status", "pending")
    .gte("payment_date", `${year}-01-01T00:00:00.000Z`)
    .order("payment_date", { ascending: true })
    .returns<PendingPaymentRow[]>();

  if (error) {
    return { data: { ...NO_PENDING_PAYMENT }, error };
  }

  const rows = data ?? [];
  if (rows.length === 0) {
    return { data: { ...NO_PENDING_PAYMENT }, error: null };
  }

  const amount = rows.reduce((sum, row) => sum + Number(row.amount), 0);

  return {
    data: {
      hasPending: true,
      amount,
      paymentMethod: rows[0].payment_method,
      oldestPendingAt: rows[0].payment_date,
    },
    error: null,
  };
}
