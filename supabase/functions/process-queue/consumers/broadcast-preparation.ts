import { DeferredError } from "../deferral.ts";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only identities go through pgmq. Credential resolution and templates stay on the Node runner. */
export async function processBroadcastPreparationMessage(
  message: Record<string, unknown>,
): Promise<void> {
  const { orgId, broadcastId } = message;
  if (
    typeof orgId !== "string" || !UUID_RE.test(orgId) ||
    typeof broadcastId !== "string" || !UUID_RE.test(broadcastId)
  ) {
    throw new Error("Invalid broadcast preparation target");
  }
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    throw new Error("Missing Supabase configuration");
  }
  const rpc = async (name: string, body: unknown): Promise<unknown> => {
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`Broadcast dispatch RPC failed (${response.status})`);
    }
    return response.json();
  };
  const config = await rpc("get_broadcast_job_dispatch_config", {});
  if (
    typeof config !== "object" || config === null ||
    !("apiBaseUrl" in config) || !("key" in config) ||
    typeof config.apiBaseUrl !== "string" || typeof config.key !== "string" ||
    config.key.length < 32
  ) {
    throw new Error("Invalid broadcast dispatcher configuration");
  }
  const url = new URL(
    `${
      config.apiBaseUrl.replace(/\/$/, "")
    }/api/internal/jobs/broadcast-preparation`,
  );
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname))
  ) {
    throw new Error("Broadcast dispatcher requires HTTPS");
  }
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      invocationId: crypto.randomUUID(),
      scheduledAt: new Date().toISOString(),
      target: { orgId, broadcastId },
    }),
    signal: AbortSignal.timeout(70_000),
  });
  if (!response.ok) {
    throw new Error(`Broadcast Node job failed (${response.status})`);
  }
  const result: unknown = await response.json();
  if (typeof result !== "object" || result === null || !("status" in result)) {
    throw new Error("Invalid broadcast job result");
  }
  if (result.status === "skipped") {
    throw new DeferredError("Broadcast runner is already active");
  }
  if (
    !("stats" in result) || typeof result.stats !== "object" ||
    result.stats === null || !("done" in result.stats)
  ) {
    throw new Error("Invalid broadcast job stats");
  }
  if (result.status === "success" && result.stats.done === true) return;
  if (result.status !== "partial" || result.stats.done !== false) {
    throw new Error("Invalid broadcast job outcome");
  }
  if (!("progressed" in result.stats) || result.stats.progressed !== true) {
    throw new DeferredError("Broadcast preparation awaits its next safe step");
  }
  // A fresh continuation resets the retry budget only after recorded progress. Losing the ack may
  // duplicate dispatch, but the locked progress/send marker makes that safe.
  await rpc("pgmq_send", {
    queue_name: "playaos_broadcast_preparation_queue",
    message: {
      type: "broadcast_preparation",
      orgId,
      broadcastId,
      retryCount: 0,
    },
  });
}
