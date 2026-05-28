import { type NextRequest, NextResponse } from "next/server";

import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { getDefaultOrgId } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { givebutterIntegrations } from "@/lib/drizzle/schema/schema";
import { resolveOrgFromHost } from "@/lib/org-context";
import {
  type GivebutterPayload,
  type GivebutterTicketPayload,
  processGivebutterPayment,
  processGivebutterTicket,
} from "@/lib/webhooks/givebutter";
import { verifyGivebutterSignature } from "@/lib/webhooks/verify-signature";

export async function POST(request: NextRequest) {
  const signature = request.headers.get("signature") || "";
  const rawPayload = await request.text();

  // Resolve the org from the request host. Each camp points its Givebutter
  // webhook at its own portal host ({slug}.playaos.app or custom domain), which
  // middleware forwards as x-org-host. The matching givebutter_integrations row
  // holds that org's webhook secret (verified below) and api key.
  const host = request.headers.get("x-org-host") ?? request.headers.get("host") ?? "";
  const org = host ? await resolveOrgFromHost(host) : null;

  const integration = org
    ? await db.query.givebutterIntegrations.findFirst({
        where: and(eq(givebutterIntegrations.orgId, org.id), eq(givebutterIntegrations.isActive, true)),
      })
    : null;

  let orgId: string;
  let secret: string;
  if (org && integration) {
    orgId = org.id;
    secret = integration.webhookSecret;
  } else {
    // Rollout fallback: the legacy single-camp env secret + default org, used
    // until each camp has its own givebutter_integrations row (Slice 3 UI).
    // Note: getDefaultOrgId() throws once more than one org exists, so this
    // fallback only works while single-tenant — multi-org camps MUST resolve
    // via host + an integration row.
    const envSecret = process.env.GIVEBUTTER_WEBHOOK_SECRET;
    if (!envSecret) {
      logError("Givebutter: no integration row and GIVEBUTTER_WEBHOOK_SECRET not configured", {
        action: "webhook:givebutter",
        extra: { host },
      });
      return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
    }
    try {
      orgId = org?.id ?? (await getDefaultOrgId());
    } catch {
      logWarning("Givebutter webhook: could not resolve org (multi-org, no integration row for host)", {
        action: "webhook:givebutter",
        extra: { host },
      });
      return NextResponse.json({ error: "Org not resolved" }, { status: 400 });
    }
    secret = envSecret;
  }

  // Guard an empty secret: timingSafeEqual("", "") returns true, so an empty
  // webhook_secret would accept an unsigned request. Treat it as misconfigured.
  if (!secret) {
    logError("Givebutter: resolved integration has an empty webhook secret", {
      action: "webhook:givebutter",
      extra: { host, orgId },
    });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (!verifyGivebutterSignature(rawPayload, signature, secret)) {
    logWarning("Givebutter webhook signature verification failed", {
      action: "webhook:givebutter",
      extra: {
        host,
        orgId,
        payloadPreview: rawPayload.slice(0, 1000),
        signatureReceived: `${signature.slice(0, 10)}...`,
      },
    });
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  try {
    const payload = JSON.parse(rawPayload) as { event: string };

    if (payload.event === "transaction.succeeded") {
      await processGivebutterPayment(payload as GivebutterPayload, rawPayload, orgId);
    } else if (payload.event === "ticket.created") {
      await processGivebutterTicket(payload as GivebutterTicketPayload, rawPayload, orgId);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    logError(error, { action: "webhook:givebutter", extra: { orgId } });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Processing failed" }, { status: 500 });
  }
}
