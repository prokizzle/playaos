"use server";

import { eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { discountCodes } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export async function createDiscountCode(formData: FormData): Promise<void> {
  const { orgId } = await requireAdminContext();

  const code = (formData.get("code") as string).toUpperCase();
  const description = formData.get("description") as string;
  const discountType = formData.get("discount_type") as string;
  const discountValue = formData.get("discount_value") as string;
  const maxUses = formData.get("max_uses") ? parseInt(formData.get("max_uses") as string, 10) : null;
  const validFrom = (formData.get("valid_from") as string) || null;
  const validUntil = (formData.get("valid_until") as string) || null;
  const year = new Date().getFullYear();

  try {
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
  } catch (error) {
    logError(error, { action: "discounts" });
    return;
  }

  invalidate.settingsDiscounts();
}

export async function toggleDiscountCode(id: string, isActive: boolean): Promise<void> {
  await requireAdminContext();

  try {
    await db.update(discountCodes).set({ isActive }).where(eq(discountCodes.id, id));
  } catch (error) {
    logError(error, { action: "discounts" });
    return;
  }

  invalidate.settingsDiscounts();
}
