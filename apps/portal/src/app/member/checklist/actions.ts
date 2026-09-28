"use server";

import { upsertOnboardingProgress } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberCustomChecklistItems } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

export async function toggleChecklistItem(itemId: string, completed: boolean) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();
      const result = await upsertOnboardingProgress({
        orgId,
        userId: profileId,
        itemId,
        completed,
        year: new Date().getFullYear(),
      });
      if (!result.ok) throw new NotFoundError("Checklist item");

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

      if (!name?.trim()) throw new ValidationError("Name is required");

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
