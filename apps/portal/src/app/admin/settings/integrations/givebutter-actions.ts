"use server";

import { dbAdmin, givebutterIntegrations, organizations } from "@playa-os/db";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { eq } from "drizzle-orm";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

export interface GivebutterIntegrationStatus {
  connected: boolean;
  isActive: boolean;
  /** Last 4 chars of the stored API key, for display only. Empty when not connected. */
  apiKeyLast4: string;
  /** Whether a webhook secret is stored. The secret itself is never returned to the client. */
  webhookSecretSet: boolean;
  /** The URL the camp pastes into Givebutter's webhook config (empty if the org has no slug). */
  webhookUrl: string;
}

export interface SaveGivebutterIntegrationInput {
  apiKey: string;
  webhookSecret: string;
}

async function buildWebhookUrl(orgId: string): Promise<string> {
  const org = await dbAdmin.query.organizations.findFirst({
    columns: { slug: true },
    where: eq(organizations.id, orgId),
  });
  return org?.slug ? `https://${org.slug}.${BASE_DOMAIN}/api/webhooks/givebutter` : "";
}

/**
 * Loads the org's Givebutter connection for the admin → settings → integrations
 * page. Returns only masked, non-sensitive fields — the api_key is reduced to its
 * last 4 chars and the webhook_secret is exposed only as a boolean.
 */
export async function getGivebutterIntegration() {
  return withErrorHandling(
    async (): Promise<GivebutterIntegrationStatus> => {
      const { orgId } = await requireAdminContext();
      const row = await dbAdmin.query.givebutterIntegrations.findFirst({
        columns: { apiKey: true, webhookSecret: true, isActive: true },
        where: eq(givebutterIntegrations.orgId, orgId),
      });
      const webhookUrl = await buildWebhookUrl(orgId);
      if (!row) {
        return { connected: false, isActive: false, apiKeyLast4: "", webhookSecretSet: false, webhookUrl };
      }
      return {
        connected: true,
        isActive: row.isActive,
        apiKeyLast4: row.apiKey.slice(-4),
        webhookSecretSet: row.webhookSecret.length > 0,
        webhookUrl,
      };
    },
    { action: "getGivebutterIntegration" },
  );
}

/**
 * Connects or replaces the org's Givebutter credentials. Both values are entered
 * by the admin from Givebutter's dashboard (Givebutter is the inbound signer, so
 * we store, not generate, the secret). Upserts on the unique org_id and rejects
 * empty values (an empty webhook_secret would defeat signature verification).
 */
export async function saveGivebutterIntegration(input: SaveGivebutterIntegrationInput) {
  return withErrorHandling(
    async (): Promise<void> => {
      const { orgId } = await requireAdminContext();
      const apiKey = input.apiKey.trim();
      const webhookSecret = input.webhookSecret.trim();
      if (!apiKey || !webhookSecret) {
        throw new ValidationError("API key and webhook secret are both required.");
      }
      await dbAdmin
        .insert(givebutterIntegrations)
        .values({ orgId, apiKey, webhookSecret, isActive: true })
        .onConflictDoUpdate({
          target: givebutterIntegrations.orgId,
          set: { apiKey, webhookSecret, isActive: true, updatedAt: new Date().toISOString() },
        });
      invalidate.settingsIntegrations();
    },
    { action: "saveGivebutterIntegration" },
  );
}

/** Enables or disables the org's Givebutter connection without deleting the credentials. */
export async function setGivebutterActive(isActive: boolean) {
  return withErrorHandling(
    async (): Promise<void> => {
      const { orgId } = await requireAdminContext();
      await dbAdmin
        .update(givebutterIntegrations)
        .set({ isActive, updatedAt: new Date().toISOString() })
        .where(eq(givebutterIntegrations.orgId, orgId));
      invalidate.settingsIntegrations();
    },
    { action: "setGivebutterActive" },
  );
}

/** Removes the org's Givebutter connection (deletes the stored credentials). */
export async function disconnectGivebutter() {
  return withErrorHandling(
    async (): Promise<void> => {
      const { orgId } = await requireAdminContext();
      await dbAdmin.delete(givebutterIntegrations).where(eq(givebutterIntegrations.orgId, orgId));
      invalidate.settingsIntegrations();
    },
    { action: "disconnectGivebutter" },
  );
}
