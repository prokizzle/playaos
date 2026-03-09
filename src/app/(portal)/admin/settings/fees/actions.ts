"use server";

import { eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { feeTiers } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export async function updateFeeTier(id: string, formData: FormData): Promise<void> {
  await requireAdminContext();

  const displayName = formData.get("display_name") as string;
  const amount = formData.get("amount") as string;
  const guideline = (formData.get("guideline") as string) || null;
  const description = (formData.get("description") as string) || null;

  try {
    await db.update(feeTiers).set({ displayName, amount, guideline, description }).where(eq(feeTiers.id, id));
  } catch (error) {
    logError(error, { action: "fees" });
    return;
  }

  invalidate.settingsFees();
}

export async function createFeeTier(formData: FormData): Promise<void> {
  const { orgId } = await requireAdminContext();

  const name = (formData.get("name") as string)?.trim().toLowerCase().replace(/\s+/g, "_") ?? "";
  const displayName = formData.get("display_name") as string;
  const amount = formData.get("amount") as string;
  const guideline = (formData.get("guideline") as string) || null;
  const description = (formData.get("description") as string) || null;
  const year = new Date().getFullYear();

  if (!name || !displayName || Number.isNaN(parseFloat(amount))) {
    return;
  }

  try {
    await db.insert(feeTiers).values({
      name,
      displayName,
      amount,
      year,
      guideline,
      description,
      orgId,
    });
  } catch (error) {
    logError(error, { action: "fees" });
    return;
  }

  invalidate.settingsFees();
}
