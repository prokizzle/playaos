"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { memberChecklistProgress, memberCustomChecklistItems } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

export async function toggleChecklistItem(itemId: string, completed: boolean) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

      await db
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

      await db.insert(memberCustomChecklistItems).values({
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

      await db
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

      await db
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
