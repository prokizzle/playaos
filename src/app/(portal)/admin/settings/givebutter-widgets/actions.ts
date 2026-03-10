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
import { withErrorHandling } from "@/lib/errors/handler";

export async function upsertWidget(formData: FormData) {
  return withErrorHandling(
    async () => {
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

      invalidate.settingsGivebutterWidgets();
    },
    { action: "upsertWidget" },
  );
}

export async function deleteWidget(id: string) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();

      await db.delete(givebutterWidgets).where(eq(givebutterWidgets.id, id));

      invalidate.settingsGivebutterWidgets();
    },
    { action: "deleteWidget" },
  );
}

export async function toggleWidget(id: string, isActive: boolean) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();

      await db
        .update(givebutterWidgets)
        .set({ isActive, updatedAt: new Date().toISOString() })
        .where(eq(givebutterWidgets.id, id));

      invalidate.settingsGivebutterWidgets();
    },
    { action: "toggleWidget" },
  );
}
