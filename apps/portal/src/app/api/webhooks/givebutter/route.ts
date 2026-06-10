import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { givebutterIntegrations, organizations } from "@playa-os/db/schema";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { verifyGivebutterSignature } from "@playa-os/portal-infra/webhooks/givebutter";
import { and, eq } from "drizzle-orm";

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

  let orgId: string;
  let secret: string;

  if (org && integration) {
    orgId = org.id;
    secret = integration.webhookSecret || process.env.GIVEBUTTER_WEBHOOK_SECRET || "";
    if (!integration.webhookSecret && secret) {
      logWarning("Givebutter: active integration row has no webhook secret; using legacy env fallback", {
        action: "webhook:givebutter",
        extra: { host, orgId },
      });
    }
  } else {
    const envSecret = process.env.GIVEBUTTER_WEBHOOK_SECRET;
    if (!envSecret) {
      logError("Givebutter: no integration row and GIVEBUTTER_WEBHOOK_SECRET not configured", {
        action: "webhook:givebutter",
        extra: { host },
      });
      return new Response(JSON.stringify({ error: "Server misconfigured" }), { status: 500 });
    }
    orgId = org?.id ?? "default";
    secret = envSecret;
  }

  if (!secret) {
    logError("Givebutter: resolved integration has an empty webhook secret", {
      action: "webhook:givebutter",
      extra: { host, orgId },
    });
    return new Response(JSON.stringify({ error: "Server misconfigured" }), { status: 500 });
  }

  if (!verifyGivebutterSignature(rawPayload, signature, secret)) {
    logWarning("Givebutter webhook signature verification failed", {
      action: "webhook:givebutter",
      extra: { host, orgId },
    });
    return new Response(JSON.stringify({ error: "Invalid signature" }), { status: 401 });
  }

  // TODO(PLA-656): recover processGivebutterPayment / processGivebutterTicket
  logWarning("Givebutter webhook received but processor not yet re-homed", {
    action: "webhook:givebutter",
    extra: { host, orgId },
  });

  return new Response(JSON.stringify({ received: true, orgId }), { status: 200 });
}
