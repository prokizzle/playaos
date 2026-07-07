"use server";

import { dbAdmin } from "@playa-os/db/client";
import { discountCodes } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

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

      await dbAdmin.insert(discountCodes).values({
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
      const { orgId } = await requireAdminContext();

      await dbAdmin
        .update(discountCodes)
        .set({ isActive })
        .where(and(eq(discountCodes.id, id), eq(discountCodes.orgId, orgId)));

      invalidate.settingsDiscounts();
    },
    { action: "toggleDiscountCode" },
  );
}
