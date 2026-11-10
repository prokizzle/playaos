const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Retried at most five times by the worker; 404 means a prior attempt already removed the orphan.
 * The delete is keyed by campaign and code id alone. An event code's job also carries `eventId`
 * (playa-0i3qp.11.4.12), used only to name the event in errors; a job without one (an annual code,
 * or one enqueued before the field) is processed the same way. Nothing here derives a year.
 */
export async function processGivebutterDiscountCleanupMessage(message: Record<string, unknown>): Promise<void> {
  const { orgId, campaignId, discountCodeId, eventId } = message;
  if (
    typeof orgId !== "string" ||
    !UUID.test(orgId) ||
    typeof campaignId !== "string" ||
    !/^\d+$/.test(campaignId) ||
    typeof discountCodeId !== "string" ||
    !/^\d+$/.test(discountCodeId) ||
    (eventId !== undefined && (typeof eventId !== "string" || !UUID.test(eventId)))
  )
    throw new Error("Invalid discount cleanup identity");
  const context = eventId ? ` (event ${eventId})` : "";
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Missing Supabase credentials");
  const response = await fetch(`${url}/rest/v1/rpc/get_givebutter_api_key`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_org_id: orgId }),
  });
  if (!response.ok) throw new Error(`Provider credential resolution failed: ${response.status}${context}`);
  const apiKey: unknown = await response.json();
  if (typeof apiKey !== "string" || !apiKey) throw new Error("Active Givebutter integration not configured");
  const deleted = await fetch(
    `https://api.givebutter.com/v1/campaigns/${campaignId}/discount-codes/${discountCodeId}`,
    { method: "DELETE", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" } },
  );
  if (!deleted.ok && deleted.status !== 404)
    throw new Error(`Provider discount cleanup failed: ${deleted.status}${context}`);
}
