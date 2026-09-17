/**
 * Replay failed Givebutter webhooks.
 * Reads from givebutter_replay queue, re-posts the original webhook payload to
 * the portal webhook so it flows through the same verified path as a live event.
 *
 * Auth: the portal route's check is `signature === <org webhook_secret>` (not an
 * HMAC — Givebutter sends the secret directly), with the org resolved from the
 * request Host / `x-org-host` subdomain. Portal middleware *overwrites* any
 * inbound `x-org-host` with the request Host (apps/portal/src/middleware.ts), so
 * a replay must POST to `https://{slug}.{BASE_DOMAIN}/api/webhooks/givebutter`
 * rather than a shared PORTAL_URL plus a forged `x-org-host` (PLA-1213).
 *
 * The Supabase service-role key is used only for the DB reads here and never
 * leaves the edge function.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Camp subdomain: lowercase alphanumerics and hyphens, 1–63 chars, no leading/trailing hyphen. */
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** Bare hostname only — no scheme, userinfo, port, path, query, or fragment. */
const BASE_DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export function isValidOrgSlug(slug: string): boolean {
  return SLUG_RE.test(slug);
}

export function isValidBaseDomain(domain: string): boolean {
  if (!domain || domain.length > 253) return false;
  if (/[/:?#@[\]\s]/.test(domain)) return false;
  return BASE_DOMAIN_RE.test(domain);
}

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

  // Fail closed: never fall back to production playaos.app from a misconfigured Edge deploy.
  // Edge Functions do not inherit Vercel NEXT_PUBLIC_* — provision NEXT_PUBLIC_BASE_DOMAIN
  // or BASE_DOMAIN on the process-queue function before arming the import job.
  const baseDomain = Deno.env.get("NEXT_PUBLIC_BASE_DOMAIN") ?? Deno.env.get("BASE_DOMAIN");
  if (!baseDomain || !isValidBaseDomain(baseDomain)) {
    throw new Error("NEXT_PUBLIC_BASE_DOMAIN (or BASE_DOMAIN) must be set to a bare hostname");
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

  const orgParams = new URLSearchParams({ id: `eq.${orgId}`, select: "slug" });
  const orgRes = await fetch(`${supabaseUrl}/rest/v1/organizations?${orgParams}`, { headers: dbHeaders });
  if (!orgRes.ok) {
    const body = await orgRes.text().catch(() => "");
    throw new Error(`Failed to resolve org slug for org ${orgId}: ${orgRes.status} ${body}`);
  }
  const orgRows = (await orgRes.json()) as Array<{ slug: string }>;
  const slug = orgRows?.[0]?.slug ?? undefined;

  if (!secret) {
    throw new Error(`Cannot authenticate replay: no webhook secret for org ${orgId}`);
  }
  if (!slug || !isValidOrgSlug(slug)) {
    throw new Error(`Cannot resolve a valid org slug for org ${orgId} (got ${JSON.stringify(slug)})`);
  }

  // 3. POST to the camp subdomain so middleware's Host→x-org-host rewrite keeps
  // the correct tenant. Do not send x-org-host — middleware overwrites it anyway.
  const replayUrl = `https://${slug}.${baseDomain}/api/webhooks/givebutter`;
  const replayRes = await fetch(replayUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      signature: secret,
    },
    body: JSON.stringify(logRows[0].payload),
  });

  if (!replayRes.ok) {
    const body = await replayRes.text().catch(() => "");
    throw new Error(`Replay failed: ${replayRes.status} ${body}`);
  }

  // 4. Mark the source log processed. The live receiver may also write a separate
  // row keyed by event:data.id; this updates the import/failure row we just replayed.
  const patchParams = new URLSearchParams({
    id: `eq.${webhookLogId}`,
    org_id: `eq.${orgId}`,
  });
  const patchRes = await fetch(`${supabaseUrl}/rest/v1/webhook_logs?${patchParams}`, {
    method: "PATCH",
    headers: { ...dbHeaders, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({
      processing_status: "processed",
      processed_at: new Date().toISOString(),
      error_message: null,
    }),
  });
  if (!patchRes.ok) {
    const body = await patchRes.text().catch(() => "");
    throw new Error(`Replay succeeded but failed to mark webhook log processed: ${patchRes.status} ${body}`);
  }
}
