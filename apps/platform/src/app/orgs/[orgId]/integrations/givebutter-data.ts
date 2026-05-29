import "server-only";

import { db, givebutterIntegrations, organizations } from "@playa-os/db";
import { eq } from "drizzle-orm";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

export interface GivebutterStatus {
  connected: boolean;
  isActive: boolean;
  apiKeyLast4: string;
  webhookSecretSet: boolean;
  webhookUrl: string;
}

async function buildWebhookUrl(orgId: string): Promise<string> {
  const org = await db.query.organizations.findFirst({ columns: { slug: true }, where: eq(organizations.id, orgId) });
  return org?.slug ? `https://${org.slug}.${BASE_DOMAIN}/api/webhooks/givebutter` : "";
}

/** Masked status — never returns the raw apiKey/webhookSecret. */
export async function getGivebutterStatus(orgId: string): Promise<GivebutterStatus> {
  const row = await db.query.givebutterIntegrations.findFirst({
    columns: { apiKey: true, webhookSecret: true, isActive: true },
    where: eq(givebutterIntegrations.orgId, orgId),
  });
  const webhookUrl = await buildWebhookUrl(orgId);
  if (!row) return { connected: false, isActive: false, apiKeyLast4: "", webhookSecretSet: false, webhookUrl };
  return {
    connected: true,
    isActive: row.isActive,
    apiKeyLast4: row.apiKey.slice(-4),
    webhookSecretSet: row.webhookSecret.length > 0,
    webhookUrl,
  };
}

/** Connect/replace credentials. Empty secret defeats signature verification → reject upstream. */
export async function saveGivebutter(orgId: string, apiKey: string, webhookSecret: string): Promise<void> {
  await db
    .insert(givebutterIntegrations)
    .values({ orgId, apiKey, webhookSecret, isActive: true })
    .onConflictDoUpdate({
      target: givebutterIntegrations.orgId,
      set: { apiKey, webhookSecret, isActive: true, updatedAt: new Date().toISOString() },
    });
}

export async function setGivebutterActive(orgId: string, isActive: boolean): Promise<void> {
  await db
    .update(givebutterIntegrations)
    .set({ isActive, updatedAt: new Date().toISOString() })
    .where(eq(givebutterIntegrations.orgId, orgId));
}

export async function disconnectGivebutter(orgId: string): Promise<void> {
  await db.delete(givebutterIntegrations).where(eq(givebutterIntegrations.orgId, orgId));
}
