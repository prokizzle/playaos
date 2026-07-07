"use server";

import { dbAdmin } from "@playa-os/db/client";
import { memberChecklistProgress, memberCustomChecklistItems } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

export async function toggleChecklistItem(itemId: string, completed: boolean) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

      await dbAdmin
        .insert(memberChecklistProgress)
        .values({
          userId: profileId,
          itemId,
          completed,
          year,
          updatedAt: new Date().toISOString(),
          orgId,
        })
        .onConflictDoUpdate({
          target: [memberChecklistProgress.userId, memberChecklistProgress.itemId, memberChecklistProgress.year],
          set: { completed, updatedAt: new Date().toISOString() },
        });

      invalidate.memberChecklist();
      track(profileId, EVENTS.CHECKLIST_ITEM_TOGGLED, { itemId, completed });
    },
    { action: "toggleChecklistItem" },
  );
}

export async function addCustomChecklistItem(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();

      const name = formData.get("name") as string;
      const categoryId = formData.get("categoryId") as string;
      const year = new Date().getFullYear();

      if (!name?.trim()) throw new Error("Name is required");

      await dbAdmin.insert(memberCustomChecklistItems).values({
        userId: profileId,
        categoryId,
        name: name.trim(),
        completed: false,
        year,
        orgId,
      });

      invalidate.memberChecklist();
      track(profileId, EVENTS.CUSTOM_CHECKLIST_ITEM_ADDED, { categoryId });
    },
    { action: "addCustomChecklistItem" },
  );
}

export async function deleteCustomChecklistItem(itemId: string) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();

      await dbAdmin
        .delete(memberCustomChecklistItems)
        .where(
          and(
            eq(memberCustomChecklistItems.id, itemId),
            eq(memberCustomChecklistItems.userId, profileId),
            eq(memberCustomChecklistItems.orgId, orgId),
          ),
        );

      invalidate.memberChecklist();
      track(profileId, EVENTS.CUSTOM_CHECKLIST_ITEM_DELETED, { itemId });
    },
    { action: "deleteCustomChecklistItem" },
  );
}

export async function toggleCustomChecklistItem(itemId: string, completed: boolean) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();

      await dbAdmin
        .update(memberCustomChecklistItems)
        .set({ completed, updatedAt: new Date().toISOString() })
        .where(
          and(
            eq(memberCustomChecklistItems.id, itemId),
            eq(memberCustomChecklistItems.userId, profileId),
            eq(memberCustomChecklistItems.orgId, orgId),
          ),
        );

      invalidate.memberChecklist();
      track(profileId, EVENTS.CHECKLIST_ITEM_TOGGLED, { itemId, completed, isCustom: true });
    },
    { action: "toggleCustomChecklistItem" },
  );
}
