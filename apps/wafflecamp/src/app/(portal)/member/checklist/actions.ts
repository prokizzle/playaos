"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { parseChecklistScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";

// The template toggle and the custom add take the scope the checklist page read with as their first
// argument; the page binds it (#2509 review round 5). Reads and writes then use one scope. Before,
// the page read the configured camp year and these wrote the clock year, so a tick could land in a
// year the page never showed. Custom item edits address their own row, whose scope the API keeps.

export async function toggleChecklistItem(rendered: unknown, itemId: string, completed: boolean) {
  return withErrorHandling(
    async () => {
      const scope = parseChecklistScope(rendered);
      const { domains, member: user } = await requirePlayaosMember();
      await domains.onboarding.setProgress(user.id, itemId, completed, scope);

      invalidate.memberChecklist();
      track(user.id, EVENTS.CHECKLIST_ITEM_TOGGLED, { itemId, completed });
    },
    { action: "toggleChecklistItem" },
  );
}

export async function addCustomChecklistItem(rendered: unknown, formData: FormData) {
  return withErrorHandling(
    async () => {
      const scope = parseChecklistScope(rendered);
      const { domains, member: user } = await requirePlayaosMember();

      const name = formData.get("name") as string;
      const categoryId = formData.get("categoryId") as string;

      if (!name?.trim()) throw new Error("Name is required");

      await domains.onboarding.createCustomItem(user.id, {
        categoryId,
        name: name.trim(),
        ...scope,
      });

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
