"use server";

import { db } from "@playa-os/db/client";
import { feeTiers } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

export async function updateFeeTier(id: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const displayName = formData.get("display_name") as string;
      const amount = formData.get("amount") as string;
      const guideline = (formData.get("guideline") as string) || null;
      const description = (formData.get("description") as string) || null;

      await db
        .update(feeTiers)
        .set({ displayName, amount, guideline, description })
        .where(and(eq(feeTiers.id, id), eq(feeTiers.orgId, orgId)));

      invalidate.settingsFees();
    },
    { action: "updateFeeTier" },
  );
}

export async function createFeeTier(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const name = (formData.get("name") as string)?.trim().toLowerCase().replace(/\s+/g, "_") ?? "";
      const displayName = formData.get("display_name") as string;
      const amount = formData.get("amount") as string;
      const guideline = (formData.get("guideline") as string) || null;
      const description = (formData.get("description") as string) || null;
      const year = new Date().getFullYear();

      if (!name || !displayName || Number.isNaN(parseFloat(amount))) {
        throw new ValidationError("Name, display name, and a valid amount are required");
      }

      await db.insert(feeTiers).values({
        name,
        displayName,
        amount,
        year,
        guideline,
        description,
        orgId,
      });

      invalidate.settingsFees();
    },
    { action: "createFeeTier" },
  );
}
