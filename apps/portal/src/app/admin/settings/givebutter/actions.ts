"use server";

import { db } from "@playa-os/db/client";
import { feeTiers, givebutterIntegrations, givebutterTierMappings, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { profileHasExplicitAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, eq } from "drizzle-orm";

async function requireFinanceContext() {
  const ctx = await requireAdminContext();
  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.id, ctx.profileId),
    columns: { role: true, adminRoles: true, isDeveloper: true },
  });
  if (!profile || !profileHasExplicitAdminRole(profile, "finance")) {
    throw new ValidationError("Finance role required.");
  }
  return ctx;
}

export async function saveApiKey(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceContext();
      const apiKey = (formData.get("apiKey") as string) ?? "";
      const webhookSecret = (formData.get("webhookSecret") as string) ?? "";
      if (!apiKey.trim()) throw new ValidationError("API key is required");
      if (!webhookSecret.trim()) throw new ValidationError("Webhook secret is required");

      await db
        .insert(givebutterIntegrations)
        .values({ orgId, apiKey: apiKey.trim(), webhookSecret: webhookSecret.trim() })
        .onConflictDoUpdate({
          target: [givebutterIntegrations.orgId],
          set: { apiKey: apiKey.trim(), webhookSecret: webhookSecret.trim() },
        });
      invalidate.settingsGivebutter();
    },
    { action: "saveApiKey" },
  );
}

export async function createTierMapping(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const feeTierId = formData.get("feeTierId") as string;
      const campaignId = formData.get("campaignId") as string;

      if (!feeTierId || !campaignId) throw new ValidationError("Fee tier and campaign ID are required");

      // Verify tier belongs to org
      const tier = await db.query.feeTiers.findFirst({
        where: and(eq(feeTiers.id, feeTierId), eq(feeTiers.orgId, orgId)),
      });
      if (!tier) throw new NotFoundError("Fee tier");

      await db
        .insert(givebutterTierMappings)
        .values({ orgId, feeTierId, campaignId })
        .onConflictDoUpdate({
          target: [givebutterTierMappings.orgId, givebutterTierMappings.feeTierId],
          set: { campaignId },
        });
      invalidate.settingsGivebutter();
    },
    { action: "createTierMapping" },
  );
}

export async function deleteTierMapping(feeTierId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const deleted = await db
        .delete(givebutterTierMappings)
        .where(and(eq(givebutterTierMappings.orgId, orgId), eq(givebutterTierMappings.feeTierId, feeTierId)))
        .returning({ id: givebutterTierMappings.id });

      if (deleted.length === 0) throw new NotFoundError("Tier mapping");
      invalidate.settingsGivebutter();
    },
    { action: "deleteTierMapping" },
  );
}

export async function triggerManualSync(): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const integration = await db.query.givebutterIntegrations.findFirst({
        where: eq(givebutterIntegrations.orgId, orgId),
        columns: { apiKey: true },
      });
      if (!integration?.apiKey) throw new ValidationError("API key not configured");

      // Placeholder: catalog sync will be wired when Givebutter client exists (PLA-717)
      invalidate.settingsGivebutter();
    },
    { action: "triggerManualSync" },
  );
}
