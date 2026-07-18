"use server";

import { deleteVaultSecret, type Tx, upsertVaultSecret } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { orgIntegrations } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, eq } from "drizzle-orm";

/**
 * Delete the Vault secrets referenced by an org's integration rows in a category
 * so they aren't orphaned when those rows are removed/replaced (ADR-053). Call
 * BEFORE deleting the rows, inside the same transaction.
 */
async function purgeCategoryVaultSecrets(tx: Tx, orgId: string, category: string): Promise<void> {
  const stale = await tx.query.orgIntegrations.findMany({
    where: and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.category, category)),
    columns: { credentialsVaultId: true },
  });
  for (const row of stale) {
    if (row.credentialsVaultId) await deleteVaultSecret(row.credentialsVaultId, { db: tx });
  }
}

export async function saveTransactionalProvider(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const provider = formData.get("provider") as string;

      // Validate before touching the DB so existing config is never deleted on bad input.
      let providerName: "resend" | "smtp" | null = null;
      let payload: Record<string, unknown> | null = null;
      if (provider === "resend") {
        const apiKey = (formData.get("apiKey") as string)?.trim();
        if (!apiKey) throw new ValidationError("Resend API key is required");
        providerName = "resend";
        payload = { apiKey };
      } else if (provider === "smtp") {
        const host = (formData.get("smtpHost") as string)?.trim();
        const port = Number(formData.get("smtpPort"));
        const user = (formData.get("smtpUser") as string)?.trim();
        const pass = (formData.get("smtpPass") as string)?.trim();
        if (!host || !Number.isInteger(port) || port <= 0 || !user || !pass)
          throw new ValidationError("All SMTP fields are required");
        providerName = "smtp";
        payload = { host, port, secure: port === 465, user, pass };
      } else if (provider !== "default") {
        throw new ValidationError("Invalid email provider");
      }
      // provider === "default" → nothing inserted; PlayaOS-managed Resend is used.

      await dbAdmin.transaction(async (tx) => {
        await purgeCategoryVaultSecrets(tx, orgId, "transactional");
        await tx
          .delete(orgIntegrations)
          .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.category, "transactional")));
        if (providerName && payload) {
          const credentialsVaultId = await upsertVaultSecret(payload, { db: tx });
          await tx.insert(orgIntegrations).values({
            orgId,
            provider: providerName,
            category: "transactional",
            credentialsVaultId,
            isActive: true,
          });
        }
      });

      invalidate.adminEmailSettings();
    },
    { action: "saveTransactionalProvider" },
  );
}

export async function saveCampaignsIntegration(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const enabled = formData.get("enabled") === "true";

      if (!enabled) {
        await dbAdmin.transaction(async (tx) => {
          await purgeCategoryVaultSecrets(tx, orgId, "campaigns");
          await tx
            .delete(orgIntegrations)
            .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.category, "campaigns")));
        });
      } else {
        const apiKey = (formData.get("apiKey") as string)?.trim();
        if (apiKey) {
          // New key provided — atomically replace the existing row + its Vault secret.
          await dbAdmin.transaction(async (tx) => {
            await purgeCategoryVaultSecrets(tx, orgId, "campaigns");
            await tx
              .delete(orgIntegrations)
              .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.category, "campaigns")));
            const credentialsVaultId = await upsertVaultSecret({ apiKey }, { db: tx });
            await tx.insert(orgIntegrations).values({
              orgId,
              provider: "brevo_campaigns",
              category: "campaigns",
              credentialsVaultId,
              isActive: true,
            });
          });
        } else {
          // No new key — require an existing row and reactivate it (secret untouched).
          const existing = await dbAdmin.query.orgIntegrations.findFirst({
            where: and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.category, "campaigns")),
            columns: { id: true },
          });
          if (!existing) throw new ValidationError("A Brevo API key is required to enable campaigns");
          await dbAdmin
            .update(orgIntegrations)
            .set({ isActive: true })
            .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.category, "campaigns")));
        }
      }

      invalidate.adminEmailSettings();
    },
    { action: "saveCampaignsIntegration" },
  );
}
