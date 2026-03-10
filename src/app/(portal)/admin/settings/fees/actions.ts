"use server";

import { eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { feeTiers } from "@/lib/drizzle/schema/schema";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";

export async function updateFeeTier(id: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();

      const displayName = formData.get("display_name") as string;
      const amount = formData.get("amount") as string;
      const guideline = (formData.get("guideline") as string) || null;
      const description = (formData.get("description") as string) || null;

      await db.update(feeTiers).set({ displayName, amount, guideline, description }).where(eq(feeTiers.id, id));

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
