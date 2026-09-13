/**
 * Process Givebutter refund events.
 * Reads from givebutter_refund queue, applies refund to local payment records.
 */

import { DeferredError } from "../deferral.ts";

/** The RPC's `error` when no payment row exists yet for the transaction (20260621000000). */
export const PAYMENT_NOT_FOUND_RPC_ERROR = "Payment not found for transaction";

export async function processGivebutterRefundMessage(message: Record<string, unknown>): Promise<void> {
  const { transactionId, orgId } = message as { transactionId: string; orgId: string };

  // Validate inputs before calling the RPC
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!transactionId || !orgId) {
    throw new Error("Missing required fields: transactionId or orgId");
  }
  if (!UUID_RE.test(orgId)) {
    throw new Error("Invalid orgId — expected UUID");
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Missing Supabase credentials");
  }

  // Call the apply_givebutter_refund RPC (defined in migration 20260609000000_pla_720_givebutter_refund_rpc.sql)
  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/apply_givebutter_refund`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
    },
    body: JSON.stringify({ transaction_id: transactionId, org_id: orgId }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Refund RPC failed: ${res.status} ${body}`);
  }

  // The RPC returns HTTP 200 with { success: false, error } for logical failures.
  // Throw rather than silently acking so pgmq redelivers/DLQs instead of dropping a real refund.
  const result = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
  if (result?.success === false && result.error === PAYMENT_NOT_FOUND_RPC_ERROR) {
    // A refund can arrive before the payment it reverses has been recorded — the
    // transaction.succeeded webhook is still in flight or being retried (PLA-1186). That is
    // a wait, not a failure: a plain throw spent one of five retries per minute and
    // dead-lettered the refund within minutes. Defer instead; MAX_DEFERRALS still bounds
    // a payment that never lands.
    throw new DeferredError(`Refund for ${transactionId} waiting on its payment: ${result.error}`);
  }
  if (!result?.success) {
    throw new Error(`Refund RPC returned failure: ${result?.error ?? "unknown error"}`);
  }
}
