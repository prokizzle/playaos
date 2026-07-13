import { dbAdmin } from "@playa-os/db/client";
import { givebutterIntegrations, organizations } from "@playa-os/db/schema";
import { BASE_DOMAIN } from "@playa-os/shared";
import { eq } from "drizzle-orm";

import { provisionGivebutterWebhook } from "./webhooks";

/** Per-org Givebutter webhook URL — the portal subdomain receiver. */
export function givebutterWebhookUrl(slug: string): string {
  return `https://${slug}.${BASE_DOMAIN}/api/webhooks/givebutter`;
}

/**
 * Connect (or re-connect) an org's Givebutter integration (PLA-766): idempotently
 * provision the webhook via the Givebutter API, then persist the api key, the
 * returned signing secret, and the webhook id. The provisioned signing secret —
 * not a manually pasted value — is authoritative for webhook verification.
 *
 * Throws if the org has no subdomain (no webhook URL) or provisioning fails; the
 * caller should surface the error and avoid storing a half-configured integration.
 */
export async function connectGivebutterIntegration(params: {
  orgId: string;
  apiKey: string;
  widgetAccountId: string;
}): Promise<void> {
  const { orgId, apiKey, widgetAccountId } = params;

  const org = await dbAdmin.query.organizations.findFirst({
    columns: { slug: true },
    where: eq(organizations.id, orgId),
  });
  if (!org?.slug) {
    throw new Error("This org has no subdomain yet, so a Givebutter webhook cannot be provisioned.");
  }

  const existing = await dbAdmin.query.givebutterIntegrations.findFirst({
    columns: { webhookId: true, webhookSecret: true },
    where: eq(givebutterIntegrations.orgId, orgId),
  });

  const { webhookId, signingSecret } = await provisionGivebutterWebhook({
    apiKey,
    webhookUrl: givebutterWebhookUrl(org.slug),
    existingWebhookId: existing?.webhookId ?? null,
    ...(existing?.webhookSecret ? { existingWebhookSecret: existing.webhookSecret } : {}),
  });

  // Provision (remote) then persist (local). If this upsert throws, the webhook
  // exists on Givebutter's side but isn't stored yet; provisioning is idempotent
  // (it re-reads by id/url), so the next connect attempt self-heals the row.
  await dbAdmin
    .insert(givebutterIntegrations)
    .values({ orgId, apiKey, widgetAccountId, webhookSecret: signingSecret, webhookId, isActive: true })
    .onConflictDoUpdate({
      target: givebutterIntegrations.orgId,
      set: {
        apiKey,
        widgetAccountId,
        webhookSecret: signingSecret,
        webhookId,
        isActive: true,
        updatedAt: new Date().toISOString(),
      },
    });
}
