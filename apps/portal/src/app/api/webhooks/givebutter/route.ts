import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { givebutterIntegrations, organizations } from "@playa-os/db/schema";
import { logWarning } from "@playa-os/portal-infra/errors/logger";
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

  // TODO(PLA-656): recover processGivebutterPayment / processGivebutterTicket
  logWarning("Givebutter webhook received but processor not yet re-homed", {
    action: "webhook:givebutter",
    extra: { host, orgId },
  });

  return new Response(JSON.stringify({ received: true, orgId }), { status: 200 });
}
