"use server";

import { dbAdmin } from "@playa-os/db/client";
import { orgIntegrations } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { encryptCredentials } from "@playa-os/portal-infra/crypto/integration";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, eq } from "drizzle-orm";

export async function saveTransactionalProvider(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const provider = formData.get("provider") as string;

      // Validate before touching the DB so existing config is never deleted on bad input
      let newRow: typeof orgIntegrations.$inferInsert | null = null;
      if (provider === "resend") {
        const apiKey = (formData.get("apiKey") as string)?.trim();
        if (!apiKey) throw new ValidationError("Resend API key is required");
        newRow = {
          orgId,
          provider: "resend",
          category: "transactional",
          credentials: encryptCredentials({ apiKey }),
          isActive: true,
        };
      } else if (provider === "smtp") {
        const host = (formData.get("smtpHost") as string)?.trim();
        const port = Number(formData.get("smtpPort"));
        const user = (formData.get("smtpUser") as string)?.trim();
        const pass = (formData.get("smtpPass") as string)?.trim();
        if (!host || !Number.isInteger(port) || port <= 0 || !user || !pass)
          throw new ValidationError("All SMTP fields are required");
        const secure = port === 465;
        newRow = {
          orgId,
          provider: "smtp",
          category: "transactional",
          credentials: encryptCredentials({ host, port, secure, user, pass }),
          isActive: true,
        };
      } else if (provider !== "default") {
        throw new ValidationError("Invalid email provider");
      }
      // provider === "default" → newRow stays null; PlayaOS managed Resend is used

      await dbAdmin.transaction(async (tx) => {
        await tx
          .delete(orgIntegrations)
          .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.category, "transactional")));
        if (newRow) await tx.insert(orgIntegrations).values(newRow);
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
        await dbAdmin
          .delete(orgIntegrations)
          .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.category, "campaigns")));
      } else {
        const apiKey = (formData.get("apiKey") as string)?.trim();
        if (apiKey) {
          // New key provided — atomically replace existing row
          await dbAdmin.transaction(async (tx) => {
            await tx
              .delete(orgIntegrations)
              .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.category, "campaigns")));
            await tx.insert(orgIntegrations).values({
              orgId,
              provider: "brevo_campaigns",
              category: "campaigns",
              credentials: encryptCredentials({ apiKey }),
              isActive: true,
            });
          });
        } else {
          // No new key — require existing row and reactivate it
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
