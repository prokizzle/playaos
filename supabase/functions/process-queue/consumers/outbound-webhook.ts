import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * Outbound webhook delivery consumer (ADR-025 / PLA-651 Slice 2).
 *
 * Reads the pending delivery + its endpoint, POSTs the (already-serialized)
 * body signed with HMAC-SHA256 in the `X-PlayaOS-Signature` header, and
 * reconciles the delivery + endpoint rows.
 *
 * - 2xx  → delivery `delivered`, endpoint `consecutive_failures` reset to 0,
 *          `last_delivery_at` bumped.
 * - else → delivery attempts++ + `last_error`, endpoint `consecutive_failures`++
 *          + `last_failure_at`. At >= 50 consecutive failures the endpoint is
 *          deactivated (`is_active=false`) and the delivery is recorded as
 *          `circuit_broken` (terminal, no throw). Otherwise we throw so pgmq
 *          retries; index.ts governs DLQ via read_ct vs MAX_RETRIES.
 *
 * Never log the endpoint `secret`.
 */

const CIRCUIT_BREAK_THRESHOLD = 50;

interface OutboundWebhookMessage {
  deliveryId: string;
  endpointId: string;
  orgId: string;
  eventType: string;
  /** Delivery idempotency key. Messages enqueued before playa-0i3qp.11.4.1 name it `eventId`. */
  deliveryKey?: string;
  /** @deprecated legacy name for `deliveryKey`; not a canonical event id. */
  eventId?: string;
  body: string;
}

interface EndpointRow {
  id: string;
  url: string;
  secret: string;
  is_active: boolean;
  consecutive_failures: number;
}

interface DeliveryRow {
  id: string;
  attempts: number;
  status: string;
}

async function signBody(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const hex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `sha256=${hex}`;
}

/** Process a single outbound webhook delivery message. */
export async function processOutboundWebhookMessage(message: Record<string, unknown>): Promise<void> {
  const { deliveryId, endpointId, orgId, body } = message as unknown as OutboundWebhookMessage;

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // Load delivery + endpoint (scoped to org).
  const { data: delivery, error: deliveryError } = await supabase
    .from("outbound_webhook_deliveries")
    .select("id, attempts, status")
    .eq("id", deliveryId)
    .eq("org_id", orgId)
    .single<DeliveryRow>();
  if (deliveryError || !delivery) {
    throw new Error(`Failed to load delivery ${deliveryId}: ${deliveryError?.message ?? "not found"}`);
  }

  // Already settled (delivered / circuit_broken) — nothing to do.
  if (delivery.status === "delivered" || delivery.status === "circuit_broken") {
    return;
  }

  const { data: endpoint, error: endpointError } = await supabase
    .from("outbound_webhook_endpoints")
    .select("id, url, secret, is_active, consecutive_failures")
    .eq("id", endpointId)
    .eq("org_id", orgId)
    .single<EndpointRow>();
  if (endpointError || !endpoint) {
    throw new Error(`Failed to load endpoint ${endpointId}: ${endpointError?.message ?? "not found"}`);
  }

  // Endpoint already circuit-broken / disabled — record and stop attempting.
  if (!endpoint.is_active) {
    const { error: brokenError } = await supabase
      .from("outbound_webhook_deliveries")
      .update({ status: "circuit_broken", updated_at: new Date().toISOString() })
      .eq("id", deliveryId)
      .eq("org_id", orgId);
    if (brokenError) {
      throw new Error(`Failed to mark delivery ${deliveryId} circuit_broken: ${brokenError.message}`);
    }
    return;
  }

  const nowIso = new Date().toISOString();
  let response: Response | null = null;
  let postError: string | null = null;

  try {
    const signature = await signBody(endpoint.secret, body);
    response = await fetch(endpoint.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-PlayaOS-Signature": signature,
      },
      body,
    });
  } catch (err) {
    postError = err instanceof Error ? err.message : "Request failed";
  }

  const succeeded = response !== null && response.ok;

  if (succeeded) {
    const { error: deliveredError } = await supabase
      .from("outbound_webhook_deliveries")
      .update({
        status: "delivered",
        attempts: delivery.attempts + 1,
        delivered_at: nowIso,
        last_error: null,
        updated_at: nowIso,
      })
      .eq("id", deliveryId)
      .eq("org_id", orgId);
    if (deliveredError) {
      throw new Error(`Failed to mark delivery ${deliveryId} delivered: ${deliveredError.message}`);
    }

    const { error: resetError } = await supabase
      .from("outbound_webhook_endpoints")
      .update({ consecutive_failures: 0, last_delivery_at: nowIso, updated_at: nowIso })
      .eq("id", endpointId)
      .eq("org_id", orgId);
    if (resetError) {
      throw new Error(`Failed to reset endpoint ${endpointId} after delivery: ${resetError.message}`);
    }
    return;
  }

  // Failure path.
  const lastError = postError ?? `HTTP ${response?.status ?? "unknown"}`;
  const newConsecutiveFailures = endpoint.consecutive_failures + 1;
  const circuitBroken = newConsecutiveFailures >= CIRCUIT_BREAK_THRESHOLD;

  const { error: endpointFailureError } = await supabase
    .from("outbound_webhook_endpoints")
    .update({
      consecutive_failures: newConsecutiveFailures,
      last_failure_at: nowIso,
      ...(circuitBroken ? { is_active: false } : {}),
      updated_at: nowIso,
    })
    .eq("id", endpointId)
    .eq("org_id", orgId);
  if (endpointFailureError) {
    throw new Error(`Failed to record endpoint ${endpointId} failure: ${endpointFailureError.message}`);
  }

  const { error: deliveryFailureError } = await supabase
    .from("outbound_webhook_deliveries")
    .update({
      status: circuitBroken ? "circuit_broken" : "failed",
      attempts: delivery.attempts + 1,
      last_error: lastError,
      updated_at: nowIso,
    })
    .eq("id", deliveryId)
    .eq("org_id", orgId);
  if (deliveryFailureError) {
    throw new Error(`Failed to record delivery ${deliveryId} failure: ${deliveryFailureError.message}`);
  }

  // Circuit-broken is terminal — do not throw (no further retries). Otherwise
  // throw so pgmq retries via the visibility timeout; index.ts moves the
  // message to the DLQ once read_ct reaches MAX_RETRIES (5).
  if (!circuitBroken) {
    throw new Error(`Outbound webhook delivery ${deliveryId} failed: ${lastError}`);
  }
}
