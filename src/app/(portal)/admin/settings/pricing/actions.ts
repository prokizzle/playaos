"use server";

import { eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { pricingWindows } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

export async function updatePricingWindow(id: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();

      const name = formData.get("name") as string;
      const startsAt = formData.get("starts_at") as string;
      const endsAt = formData.get("ends_at") as string;
      const baseAmount = formData.get("base_amount") as string;
      const minAmount = formData.get("min_amount") ? (formData.get("min_amount") as string) : null;
      const maxAmount = formData.get("max_amount") ? (formData.get("max_amount") as string) : null;

      await db
        .update(pricingWindows)
        .set({
          name,
          startsAt,
          endsAt,
          baseAmount,
          minAmount,
          maxAmount,
        })
        .where(eq(pricingWindows.id, id));

      invalidate.settingsPricing();
    },
    { action: "updatePricingWindow" },
  );
}

export async function createPricingWindow(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const feeTierId = formData.get("fee_tier_id") as string;
      const name = formData.get("name") as string;
      const startsAt = formData.get("starts_at") as string;
      const endsAt = formData.get("ends_at") as string;
      const baseAmount = formData.get("base_amount") as string;
      const year = new Date().getFullYear();

      await db.insert(pricingWindows).values({
        feeTierId,
        name,
        startsAt,
        endsAt,
        baseAmount,
        year,
        orgId,
      });

      invalidate.settingsPricing();
    },
    { action: "createPricingWindow" },
  );
}
