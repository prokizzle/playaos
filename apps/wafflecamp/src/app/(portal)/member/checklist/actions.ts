"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requirePlayaosMember } from "@/lib/playaos/request";

export async function toggleChecklistItem(itemId: string, completed: boolean) {
  return withErrorHandling(
    async () => {
      const { domains, member: user } = await requirePlayaosMember();
      await domains.onboarding.setProgress(user.id, itemId, completed, new Date().getFullYear());

      invalidate.memberChecklist();
      track(user.id, EVENTS.CHECKLIST_ITEM_TOGGLED, { itemId, completed });
    },
    { action: "toggleChecklistItem" },
  );
}

export async function addCustomChecklistItem(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { domains, member: user } = await requirePlayaosMember();

      const name = formData.get("name") as string;
      const categoryId = formData.get("categoryId") as string;
      const year = new Date().getFullYear();

      if (!name?.trim()) throw new Error("Name is required");

      await domains.onboarding.createCustomItem(user.id, { categoryId, name: name.trim(), year });

      invalidate.memberChecklist();
      track(user.id, EVENTS.CUSTOM_CHECKLIST_ITEM_ADDED, { categoryId });
    },
    { action: "addCustomChecklistItem" },
  );
}

export async function deleteCustomChecklistItem(itemId: string) {
  return withErrorHandling(
    async () => {
      const { domains, member: user } = await requirePlayaosMember();

      await domains.onboarding.deleteCustomItem(user.id, itemId);

      invalidate.memberChecklist();
      track(user.id, EVENTS.CUSTOM_CHECKLIST_ITEM_DELETED, { itemId });
    },
    { action: "deleteCustomChecklistItem" },
  );
}

export async function toggleCustomChecklistItem(itemId: string, completed: boolean) {
  return withErrorHandling(
    async () => {
      const { domains, member: user } = await requirePlayaosMember();

      await domains.onboarding.updateCustomItem(user.id, itemId, completed);

      invalidate.memberChecklist();
      track(user.id, EVENTS.CHECKLIST_ITEM_TOGGLED, { itemId, completed, isCustom: true });
    },
    { action: "toggleCustomChecklistItem" },
  );
}
