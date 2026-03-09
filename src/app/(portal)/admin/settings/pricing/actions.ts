"use server";

import { eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { pricingWindows } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export async function updatePricingWindow(id: string, formData: FormData): Promise<void> {
  await requireAdminContext();

  const name = formData.get("name") as string;
  const startsAt = formData.get("starts_at") as string;
  const endsAt = formData.get("ends_at") as string;
  const baseAmount = formData.get("base_amount") as string;
  const minAmount = formData.get("min_amount") ? (formData.get("min_amount") as string) : null;
  const maxAmount = formData.get("max_amount") ? (formData.get("max_amount") as string) : null;

  try {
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
  } catch (error) {
    logError(error, { action: "pricing" });
    return;
  }

  invalidate.settingsPricing();
}

export async function createPricingWindow(formData: FormData): Promise<void> {
  const { orgId } = await requireAdminContext();

  const feeTierId = formData.get("fee_tier_id") as string;
  const name = formData.get("name") as string;
  const startsAt = formData.get("starts_at") as string;
  const endsAt = formData.get("ends_at") as string;
  const baseAmount = formData.get("base_amount") as string;
  const year = new Date().getFullYear();

  try {
    await db.insert(pricingWindows).values({
      feeTierId,
      name,
      startsAt,
      endsAt,
      baseAmount,
      year,
      orgId,
    });
  } catch (error) {
    logError(error, { action: "pricing" });
    return;
  }

  invalidate.settingsPricing();
}
