import "server-only";

import { dbAdmin, givebutterIntegrations, organizations } from "@playa-os/db";
import {
  disconnectGivebutterCredentials,
  resolveGivebutterSecrets,
} from "@playa-os/portal-data/givebutter/credentials";
import { BASE_DOMAIN } from "@playa-os/shared";
import { eq } from "drizzle-orm";

export interface GivebutterStatus {
  connected: boolean;
  isActive: boolean;
  apiKeyLast4: string;
  widgetAccountId: string | null;
  webhookSecretSet: boolean;
  webhookUrl: string;
}

async function buildWebhookUrl(orgId: string): Promise<string> {
  const org = await dbAdmin.query.organizations.findFirst({
    columns: { slug: true },
    where: eq(organizations.id, orgId),
  });
  return org?.slug ? `https://${org.slug}.${BASE_DOMAIN}/api/webhooks/givebutter` : "";
}

/** Masked status — never returns the raw apiKey/webhookSecret. */
export async function getGivebutterStatus(orgId: string): Promise<GivebutterStatus> {
  const row = await dbAdmin.query.givebutterIntegrations.findFirst({
    columns: { credentialsVaultId: true, apiKey: true, widgetAccountId: true, webhookSecret: true, isActive: true },
    where: eq(givebutterIntegrations.orgId, orgId),
  });
  const webhookUrl = await buildWebhookUrl(orgId);
  if (!row)
    return {
      connected: false,
      isActive: false,
      apiKeyLast4: "",
      widgetAccountId: null,
      webhookSecretSet: false,
      webhookUrl,
    };
  const secrets = await resolveGivebutterSecrets(row);
  return {
    connected: true,
    isActive: row.isActive,
    apiKeyLast4: secrets.apiKey.slice(-4),
    widgetAccountId: row.widgetAccountId,
    webhookSecretSet: secrets.webhookSecret.length > 0,
    webhookUrl,
  };
}

export async function setGivebutterActive(orgId: string, isActive: boolean): Promise<void> {
  await dbAdmin
    .update(givebutterIntegrations)
    .set({ isActive, updatedAt: new Date().toISOString() })
    .where(eq(givebutterIntegrations.orgId, orgId));
}

export async function disconnectGivebutter(orgId: string): Promise<void> {
  await disconnectGivebutterCredentials(orgId);
}
