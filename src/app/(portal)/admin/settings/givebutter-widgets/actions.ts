"use server";

import { eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import {
  assertValidTierKey,
  assertValidWidgetCategory,
  assertValidWidgetId,
  type WidgetCategory,
} from "@/lib/contracts";
import { db } from "@/lib/drizzle";
import { givebutterWidgets } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export async function upsertWidget(formData: FormData): Promise<void> {
  const { orgId } = await requireAdminContext();

  const category = formData.get("category") as string;
  const tierKey = formData.get("tier_key") as string;
  const widgetId = (formData.get("widget_id") as string).trim();
  const label = (formData.get("label") as string)?.trim() || null;
  const year = new Date().getFullYear();

  // Contract enforcement
  assertValidWidgetCategory(category);
  assertValidTierKey(category as WidgetCategory, tierKey);
  assertValidWidgetId(widgetId);

  try {
    await db
      .insert(givebutterWidgets)
      .values({
        category,
        tierKey,
        widgetId,
        label,
        year,
        isActive: true,
        updatedAt: new Date().toISOString(),
        orgId,
      })
      .onConflictDoUpdate({
        target: [givebutterWidgets.category, givebutterWidgets.tierKey, givebutterWidgets.year],
        set: {
          widgetId,
          label,
          isActive: true,
          updatedAt: new Date().toISOString(),
        },
      });
  } catch (error) {
    logError(error, { action: "givebutter-widgets" });
    return;
  }

  invalidate.settingsGivebutterWidgets();
}

export async function deleteWidget(id: string): Promise<void> {
  await requireAdminContext();

  try {
    await db.delete(givebutterWidgets).where(eq(givebutterWidgets.id, id));
  } catch (error) {
    logError(error, { action: "givebutter-widgets" });
    return;
  }

  invalidate.settingsGivebutterWidgets();
}

export async function toggleWidget(id: string, isActive: boolean): Promise<void> {
  await requireAdminContext();

  try {
    await db
      .update(givebutterWidgets)
      .set({ isActive, updatedAt: new Date().toISOString() })
      .where(eq(givebutterWidgets.id, id));
  } catch (error) {
    logError(error, { action: "givebutter-widgets" });
    return;
  }

  invalidate.settingsGivebutterWidgets();
}
