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
    select: "payload,event_type,org_id,processing_status",
  });
  const logRes = await fetch(`${supabaseUrl}/rest/v1/webhook_logs?${logParams}`, { headers: dbHeaders });
  if (!logRes.ok) {
    const body = await logRes.text().catch(() => "");
    throw new Error(`Failed to fetch webhook log ${webhookLogId}: ${logRes.status} ${body}`);
  }
  const logRows = (await logRes.json()) as Array<{ payload: unknown; event_type: string; org_id: string; processing_status?: string }>;
  if (!logRows?.length) {
    throw new Error(`Webhook log ${webhookLogId} not found`);
  }
  // Cross-tenant guard — the record must belong to the expected org.
  if (logRows[0].org_id !== orgId) {
    throw new Error(`Webhook log ${webhookLogId} belongs to org ${logRows[0].org_id}, not ${orgId}`);
  }

  let payload = logRows[0].payload;
  let replayVersion = message.replayVersion;
  let metadata = typeof payload === "object" && payload !== null ? payload as Record<string, unknown> : {};
  if (logRows[0].processing_status === "processed") return;
  const versioned = typeof replayVersion === "number" && Number.isInteger(replayVersion) && replayVersion > 0;
  if (versioned) {
    if (metadata.playaos_replay_version !== replayVersion || metadata.playaos_replay_state !== "queued") return;
  } else {
    const claimId = typeof message.replayClaimId === "string" ? message.replayClaimId : `legacy:${webhookLogId}`;
    if (metadata.playaos_replay_state === "queued") {
      // Only the original queue message may resume an unversioned legacy claim.
      // Admin versions clear this id, so an old message cannot replay a new payer.
      if (metadata.playaos_replay_claim_id !== claimId) return;
      replayVersion = metadata.playaos_replay_version;
    } else {
      if (metadata.playaos_replay_claim_id === claimId) return;
      const previousVersion = metadata.playaos_replay_version;
      const previousState = metadata.playaos_replay_state;
      replayVersion = typeof previousVersion === "number" && Number.isSafeInteger(previousVersion) && previousVersion >= 0 ? previousVersion + 1 : 1;
      const claimed = { ...metadata, playaos_replay_version: replayVersion, playaos_replay_state: "queued", playaos_replay_claim_id: claimId };
      const claimParams = new URLSearchParams({ id: `eq.${webhookLogId}`, org_id: `eq.${orgId}`, "payload->>playaos_replay_version": previousVersion == null ? "is.null" : `eq.${previousVersion}`, "payload->>playaos_replay_state": previousState == null ? "is.null" : `eq.${previousState}` });
      if (logRows[0].processing_status) claimParams.set("processing_status", `eq.${logRows[0].processing_status}`);
      const claim = await fetch(`${supabaseUrl}/rest/v1/webhook_logs?${claimParams}`, {
        method: "PATCH", headers: { ...dbHeaders, "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify({ processing_status: "pending", payload: claimed }),
      });
      if (!claim.ok) throw new Error("Failed to claim legacy webhook replay");
      const claimedRows = await claim.json() as Array<{ payload: Record<string, unknown> }>;
      if (!claimedRows[0]) return; // An admin/other queue delivery claimed it first.
      metadata = claimedRows[0].payload;
      payload = metadata;
    }
  }

  if (typeof replayVersion !== "number" || !Number.isSafeInteger(replayVersion) || replayVersion < 1) throw new Error("Invalid replay claim version");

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
  // Queue visibility is 30 seconds. Claim this dispatch atomically before I/O;
  // keep state queued so admin rematches stay blocked and crash recovery expires.
  const leaseUntil = metadata.playaos_replay_dispatch_until;
  if (typeof leaseUntil === "string" && Date.parse(leaseUntil) > Date.now()) {
    throw new Error("Webhook replay dispatch is already in progress");
  }
  const dispatchId = crypto.randomUUID();
  const dispatchParams = new URLSearchParams({
    id: `eq.${webhookLogId}`,
    org_id: `eq.${orgId}`,
    "payload->>playaos_replay_version": `eq.${replayVersion}`,
    "payload->>playaos_replay_state": "eq.queued",
    "payload->>playaos_replay_dispatch_id": metadata.playaos_replay_dispatch_id == null ? "is.null" : `eq.${metadata.playaos_replay_dispatch_id}`,
    processing_status: "neq.processed",
  });
  const dispatched = { ...metadata, playaos_replay_dispatch_id: dispatchId, playaos_replay_dispatch_until: new Date(Date.now() + 330_000).toISOString() };
  const claim = await fetch(`${supabaseUrl}/rest/v1/webhook_logs?${dispatchParams}`, {
    method: "PATCH", headers: { ...dbHeaders, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ payload: dispatched }), signal: AbortSignal.timeout(10_000),
  });
  if (!claim.ok) throw new Error("Failed to claim webhook replay dispatch");
  if (!(await claim.json() as unknown[]).length) throw new Error("Webhook replay dispatch claim changed");
  dispatchParams.set("payload->>playaos_replay_dispatch_id", `eq.${dispatchId}`);
  let receiverFinishedWithFailure = false;
  try {
    const replayRes = await fetch(replayUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", signature: secret },
      body: JSON.stringify(payload),
      // Stop waiting after 25s; ambiguity retains the lease until receiver expiry.
      signal: AbortSignal.timeout(25_000),
    });
    if (!replayRes.ok) {
      receiverFinishedWithFailure = true;
      throw new Error(`Replay failed: ${replayRes.status}`);
    }
    const patchRes = await fetch(`${supabaseUrl}/rest/v1/webhook_logs?${dispatchParams}`, {
      method: "PATCH", headers: { ...dbHeaders, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({
        payload: { ...metadata, playaos_replay_state: "completed", playaos_replay_dispatch_id: null, playaos_replay_dispatch_until: null },
        processing_status: "processed", processed_at: new Date().toISOString(), error_message: null,
      }), signal: AbortSignal.timeout(10_000),
    });
    if (!patchRes.ok || !(await patchRes.json() as unknown[]).length) {
      throw new Error("Replay succeeded but failed to mark webhook log processed: dispatch claim changed or update failed");
    }
  } catch (error) {
    // A rejected/aborted POST or failed completion is ambiguous: the receiver
    // may still be running. Retain the lease beyond its 300-second limit.
    if (!receiverFinishedWithFailure) throw error;
    // An actual non-2xx response confirms the receiver finished; release our lease.
    const release = await fetch(`${supabaseUrl}/rest/v1/webhook_logs?${dispatchParams}`, {
      method: "PATCH", headers: { ...dbHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ payload: { ...metadata, playaos_replay_dispatch_id: null, playaos_replay_dispatch_until: null } }), signal: AbortSignal.timeout(10_000),
    });
    if (!release.ok) throw new Error("Failed to release webhook replay dispatch");
    throw error;
  }

}
