/**
 * Givebutter orphan cleanup consumer (PLA-762).
 * Processes messages from givebutter_orphan_cleanup queue.
 *
 * Checks if a refund transaction now has a matching local payment.
 * If found, enqueues the refund for processing. If not, throws — the pgmq
 * visibility-timeout retry redelivers the message, and the queue's max-retry
 * policy moves it to the DLQ once exhausted.
 */

export async function processGivebutterOrphanCleanupMessage(message: Record<string, unknown>): Promise<void> {
  const { transactionId, orgId, retryCount } = message as {
    transactionId: string;
    orgId: string;
    retryCount: number;
  };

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

  // Check if payment now exists — scoped to org for cross-tenant safety
  const params = new URLSearchParams({
    givebutter_transaction_id: `eq.${transactionId}`,
    org_id: `eq.${orgId}`,
    select: "id",
    limit: "1",
  });

  const res = await fetch(`${supabaseUrl}/rest/v1/payments?${params}`, {
    headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Failed to query payments: ${res.status} ${body}`);
  }

  const rows = (await res.json()) as Array<{ id: string }>;

  if (rows.length > 0) {
    // Payment found — resolve by enqueuing refund processing
    const sendRes = await fetch(`${supabaseUrl}/rest/v1/rpc/pgmq_send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
      },
      body: JSON.stringify({
        queue_name: "playaos_givebutter_refund_queue",
        // Conform to GivebutterRefundPayload (queue/types.ts): type discriminant +
        // retryCount. This is a fresh refund attempt, so retryCount starts at 0.
        message: { type: "givebutter_refund", transactionId, orgId, retryCount: 0 },
      }),
    });

    if (!sendRes.ok) {
      const body = await sendRes.text().catch(() => "");
      throw new Error(`pgmq_send failed: ${sendRes.status} ${body}`);
    }

    return;
  }

  // Payment still not found — re-enqueue with backoff or let DLQ handle it
  throw new Error(`Orphan transaction ${transactionId} still unresolved after ${retryCount ?? 0} retries`);
}
