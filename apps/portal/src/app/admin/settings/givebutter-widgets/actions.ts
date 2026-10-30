"use server";

import { dbAdmin } from "@playa-os/db/client";
import { givebutterWidgets } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  assertValidTierKey,
  assertValidWidgetCategory,
  assertValidWidgetId,
  type WidgetCategory,
} from "@playa-os/portal-data/contracts";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, isNull } from "drizzle-orm";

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

      await dbAdmin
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
          target: [
            givebutterWidgets.orgId,
            givebutterWidgets.category,
            givebutterWidgets.tierKey,
            givebutterWidgets.year,
          ],
          targetWhere: isNull(givebutterWidgets.eventId),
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
      const { orgId } = await requireAdminContext();

      await dbAdmin
        .delete(givebutterWidgets)
        .where(and(eq(givebutterWidgets.id, id), eq(givebutterWidgets.orgId, orgId)));

      invalidate.settingsGivebutterWidgets();
    },
    { action: "deleteWidget" },
  );
}

export async function toggleWidget(id: string, isActive: boolean) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await dbAdmin
        .update(givebutterWidgets)
        .set({ isActive, updatedAt: new Date().toISOString() })
        .where(and(eq(givebutterWidgets.id, id), eq(givebutterWidgets.orgId, orgId)));

      invalidate.settingsGivebutterWidgets();
    },
    { action: "toggleWidget" },
  );
}
