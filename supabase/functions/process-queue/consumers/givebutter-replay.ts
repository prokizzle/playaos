/**
 * Replay failed Givebutter webhooks.
 * Reads from givebutter_replay queue, re-posts the original webhook payload to
 * the portal webhook so it flows through the same verified path as a live event.
 *
 * Auth: the portal route's check is `signature === <org webhook_secret>` (not an
 * HMAC — Givebutter sends the secret directly), with the org resolved from the
 * `x-org-host` subdomain. So a valid replay just echoes the org's webhook_secret
 * as the `signature` header and sets `x-org-host` to `{slug}.{BASE_DOMAIN}`. The
 * Supabase service-role key is used only for the DB reads here and never leaves
 * the edge function.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function processGivebutterReplayMessage(message: Record<string, unknown>): Promise<void> {
  const { webhookLogId, orgId } = message as { webhookLogId: string; orgId: string };

  if (!webhookLogId || !UUID_RE.test(webhookLogId)) {
    throw new Error("Invalid webhookLogId — expected UUID");
  }
  if (!orgId || !UUID_RE.test(orgId)) {
    throw new Error("Invalid orgId — expected UUID");
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Missing Supabase credentials");
  }

  // Never fall back to the Supabase URL — that route doesn't exist there and we
  // must not post the payload to the wrong host.
  const portalUrl = Deno.env.get("PORTAL_URL");
  if (!portalUrl) {
    throw new Error("PORTAL_URL not configured — cannot replay webhook");
  }
  // The org's webhook secret travels in the signature header, so require HTTPS to
  // avoid sending it in cleartext from a misconfigured environment.
  if (!portalUrl.startsWith("https://")) {
    throw new Error("PORTAL_URL must be https — refusing to send the webhook secret over cleartext");
  }

  const dbHeaders = { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` };

  // 1. Fetch the original webhook log entry — scoped to org. URLSearchParams
  // prevents injection of &, =, and other special characters. PostgREST returns
  // a bare JSON array, not { data, error } like the Supabase JS client.
  const logParams = new URLSearchParams({
    id: `eq.${webhookLogId}`,
    org_id: `eq.${orgId}`,
    select: "payload,event_type,org_id",
  });
  const logRes = await fetch(`${supabaseUrl}/rest/v1/webhook_logs?${logParams}`, { headers: dbHeaders });
  if (!logRes.ok) {
    const body = await logRes.text().catch(() => "");
    throw new Error(`Failed to fetch webhook log ${webhookLogId}: ${logRes.status} ${body}`);
  }
  const logRows = (await logRes.json()) as Array<{ payload: unknown; event_type: string; org_id: string }>;
  if (!logRows?.length) {
    throw new Error(`Webhook log ${webhookLogId} not found`);
  }
  // Cross-tenant guard — the record must belong to the expected org.
  if (logRows[0].org_id !== orgId) {
    throw new Error(`Webhook log ${webhookLogId} belongs to org ${logRows[0].org_id}, not ${orgId}`);
  }

  // 2. Resolve the org's webhook secret via the locked-down SECURITY DEFINER RPC
  // (ADR-053). It reads the secret from Vault when the integration has been
  // migrated, else the legacy plaintext column — the vault schema is never
  // exposed to PostgREST. The RPC already filters to the active integration.
  const secretRes = await fetch(`${supabaseUrl}/rest/v1/rpc/get_givebutter_webhook_secret`, {
    method: "POST",
    headers: { ...dbHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({ p_org_id: orgId }),
  });
  if (!secretRes.ok) {
    const body = await secretRes.text().catch(() => "");
    throw new Error(`Failed to resolve webhook secret for org ${orgId}: ${secretRes.status} ${body}`);
  }
  const secret: string | undefined = ((await secretRes.json()) as string | null) ?? undefined;

  // The per-org provisioned secret is authoritative (PLA-766) — there is no env
  // fallback. Resolve the org slug for the x-org-host header.
  let slug: string | undefined;
  if (secret) {
    const orgParams = new URLSearchParams({ id: `eq.${orgId}`, select: "slug" });
    const orgRes = await fetch(`${supabaseUrl}/rest/v1/organizations?${orgParams}`, { headers: dbHeaders });
    if (orgRes.ok) {
      const orgRows = (await orgRes.json()) as Array<{ slug: string }>;
      slug = orgRows?.[0]?.slug ?? undefined;
    }
  }

  if (!secret) {
    throw new Error(`Cannot authenticate replay: no webhook secret for org ${orgId}`);
  }
  if (!slug) {
    throw new Error(`Cannot resolve org slug for org ${orgId} (needed for x-org-host)`);
  }

  const baseDomain = Deno.env.get("NEXT_PUBLIC_BASE_DOMAIN") ?? "playaos.app";

  // 3. Re-post through the route's normal verified path: signature === secret,
  // org resolved from the x-org-host subdomain. No service-role key on the wire.
  const replayRes = await fetch(`${portalUrl}/api/webhooks/givebutter`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      signature: secret,
      "x-org-host": `${slug}.${baseDomain}`,
    },
    body: JSON.stringify(logRows[0].payload),
  });

  if (!replayRes.ok) {
    const body = await replayRes.text().catch(() => "");
    throw new Error(`Replay failed: ${replayRes.status} ${body}`);
  }
}
