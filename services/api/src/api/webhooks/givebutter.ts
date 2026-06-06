import { dbAdmin } from "@playa-os/db/client";
import { givebutterIntegrations, organizations } from "@playa-os/db/schema";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { verifyGivebutterSignature } from "@playa-os/portal-infra/webhooks/givebutter";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";

/**
 * Givebutter inbound webhook receiver (PLA-656, re-homed from the deleted root
 * route src/app/api/webhooks/givebutter/route.ts — ADR-031). Resolves the org
 * from the host header, loads that org's givebutter_integrations row via dbAdmin
 * (RLS bypass), verifies the signature header against the stored webhook secret,
 * and dispatches to the Givebutter payment/ticket processors. Mounted at
 * /api/webhooks/givebutter. No auth — Givebutter uses the signature header.
 */
const givebutterWebhook = new Hono();

givebutterWebhook.post("/", async (c) => {
  const signature = c.req.header("signature") ?? "";
  const rawPayload = await c.req.text();

  const host = c.req.header("x-org-host") ?? c.req.header("host") ?? "";
  const org = host
    ? await dbAdmin.query.organizations.findFirst({
        where: eq(organizations.subdomain, host.replace(/\.playaos\.app.*/, "").replace(/\.local.*/, "")),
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
    secret = integration.webhookSecret;
  } else {
    // Rollout fallback: legacy single-camp env secret + default org.
    const envSecret = process.env.GIVEBUTTER_WEBHOOK_SECRET;
    if (!envSecret) {
      logError("Givebutter: no integration row and GIVEBUTTER_WEBHOOK_SECRET not configured", {
        action: "webhook:givebutter",
        extra: { host },
      });
      return c.json({ error: "Server misconfigured" }, 500);
    }
    orgId = org?.id ?? "default";
    secret = envSecret;
  }

  if (!secret) {
    logError("Givebutter: resolved integration has an empty webhook secret", {
      action: "webhook:givebutter",
      extra: { host, orgId },
    });
    return c.json({ error: "Server misconfigured" }, 500);
  }

  if (!verifyGivebutterSignature(rawPayload, signature, secret)) {
    logWarning("Givebutter webhook signature verification failed", {
      action: "webhook:givebutter",
      extra: { host, orgId },
    });
    return c.json({ error: "Invalid signature" }, 401);
  }

  // TODO(PLA-656): recover processGivebutterPayment / processGivebutterTicket
  // from the deleted root lib/webhooks/givebutter.ts (deleted in #574). The
  // processor handles dues payments, ticket purchases, email notifications,
  // and queue enqueue. Tracked under PLA-656/PLA-487.
  logWarning("Givebutter webhook received but processor not yet re-homed", {
    action: "webhook:givebutter",
    extra: { host, orgId },
  });

  return c.json({ received: true, orgId }, 200);
});

export { givebutterWebhook };
