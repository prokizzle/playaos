"use server";

import { eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { discountCodes } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

export async function createDiscountCode(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const code = (formData.get("code") as string).toUpperCase();
      const description = formData.get("description") as string;
      const discountType = formData.get("discount_type") as string;
      const discountValue = formData.get("discount_value") as string;
      const maxUses = formData.get("max_uses") ? parseInt(formData.get("max_uses") as string, 10) : null;
      const validFrom = (formData.get("valid_from") as string) || null;
      const validUntil = (formData.get("valid_until") as string) || null;
      const year = new Date().getFullYear();

      await db.insert(discountCodes).values({
        code,
        description,
        discountType,
        discountValue,
        maxUses,
        validFrom,
        validUntil,
        year,
        orgId,
      });

      invalidate.settingsDiscounts();
    },
    { action: "createDiscountCode" },
  );
}

export async function toggleDiscountCode(id: string, isActive: boolean) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();

      await db.update(discountCodes).set({ isActive }).where(eq(discountCodes.id, id));

      invalidate.settingsDiscounts();
    },
    { action: "toggleDiscountCode" },
  );
}
