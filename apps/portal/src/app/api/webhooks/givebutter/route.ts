import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { givebutterIntegrations, organizations } from "@playa-os/db/schema";
import {
  ATTENDEE_NOT_FOUND_ERROR,
  type GivebutterTicketPayload,
  PAYMENT_ORG_MISMATCH_ERROR,
  processGivebutterTicket,
} from "@playa-os/portal-data/givebutter/processors/process-ticket";
import { logWarning } from "@playa-os/portal-infra/errors/logger";
import { verifyGivebutterSignature } from "@playa-os/portal-infra/webhooks/givebutter";
import { and, eq } from "drizzle-orm";

/** Narrow a verified webhook body to a ticket.created payload before dispatching. */
function isTicketCreatedPayload(value: unknown): value is GivebutterTicketPayload {
  if (typeof value !== "object" || value === null) return false;
  const event = (value as { event?: unknown }).event;
  if (event !== "ticket.created") return false;
  const data = (value as { data?: unknown }).data as Record<string, unknown> | undefined;
  return (
    !!data &&
    typeof data.id === "string" &&
    typeof data.email === "string" &&
    typeof data.title === "string" &&
    typeof data.created_at === "string" &&
    typeof data.transaction_id === "string" &&
    typeof data.price === "number"
  );
}

/**
 * Givebutter inbound webhook receiver (PLA-656, re-homed from the deleted root
 * route src/app/api/webhooks/givebutter/route.ts — ADR-031). Resolves the org
 * from the host header, loads that org's givebutter_integrations row via dbAdmin,
 * verifies the signature header against the stored webhook secret, and dispatches
 * to the Givebutter payment/ticket processors.
 */
export async function POST(request: NextRequest) {
  const signature = request.headers.get("signature") ?? "";
  const rawPayload = await request.text();

  const host = request.headers.get("x-org-host") ?? request.headers.get("host") ?? "";
  const subdomain = host.split(".")[0] ?? "";
  const org = subdomain
    ? await dbAdmin.query.organizations.findFirst({
        where: eq(organizations.slug, subdomain),
        columns: { id: true },
      })
    : null;

  const integration = org
    ? await dbAdmin.query.givebutterIntegrations.findFirst({
        where: and(eq(givebutterIntegrations.orgId, org.id), eq(givebutterIntegrations.isActive, true)),
      })
    : null;

  // The per-org provisioned signing secret is authoritative (PLA-766) — there is
  // no global env fallback. An org with no active, provisioned integration cannot
  // be verified and is rejected.
  const orgId = org?.id;
  const secret = integration?.webhookSecret;

  if (!orgId || !secret) {
    logWarning("Givebutter webhook rejected: no active integration with a webhook secret", {
      action: "webhook:givebutter",
      extra: { host, reason: "no_integration" },
    });
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }

  if (!verifyGivebutterSignature(rawPayload, signature, secret)) {
    logWarning("Givebutter webhook signature verification failed", {
      action: "webhook:givebutter",
      extra: { host, orgId, reason: "bad_signature" },
    });
    return new Response(JSON.stringify({ error: "Invalid signature" }), { status: 401 });
  }

  let event: unknown;
  try {
    event = JSON.parse(rawPayload);
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400 });
  }

  // ticket.created is handled (PLA-529). The payment/refund processors are not yet
  // re-homed (TODO PLA-656).
  if (isTicketCreatedPayload(event)) {
    const result = await processGivebutterTicket({ db: dbAdmin }, event, orgId);
    if (!result.success) {
      logWarning("Givebutter ticket.created processing did not complete", {
        action: "webhook:givebutter",
        extra: { host, orgId, error: result.error },
      });
      // Only non-retryable anomalies are acked with 200 to avoid a retry storm: an unknown
      // attendee (PLA-530 not yet shipped) or a cross-org transaction-id collision. Every
      // other failure — payment create/lookup failure or an unexpected processing error —
      // returns 500 so Givebutter retries.
      if (result.error !== ATTENDEE_NOT_FOUND_ERROR && result.error !== PAYMENT_ORG_MISMATCH_ERROR) {
        return new Response(JSON.stringify({ error: "Processing failed" }), { status: 500 });
      }
    }
    return new Response(JSON.stringify({ received: true, orgId, event: "ticket.created" }), { status: 200 });
  }

  // TODO(PLA-656): recover processGivebutterPayment / processGivebutterRefund dispatch
  logWarning("Givebutter webhook received but processor not yet re-homed", {
    action: "webhook:givebutter",
    extra: { host, orgId, event: (event as { event?: unknown })?.event },
  });

  return new Response(JSON.stringify({ received: true, orgId }), { status: 200 });
}
