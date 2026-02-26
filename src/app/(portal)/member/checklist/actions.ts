"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { createClient } from "@/lib/supabase/server";

export async function toggleChecklistItem(itemId: string, completed: boolean) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();
      const year = new Date().getFullYear();

      const { error } = await supabase.from("member_checklist_progress").upsert(
        {
          user_id: user.id,
          item_id: itemId,
          completed,
          year,
          updated_at: new Date().toISOString(),
        },
        {
          onConflict: "user_id,item_id,year",
        },
      );

      if (error) throw error;

      invalidate.memberChecklist();
      track(user.id, EVENTS.CHECKLIST_ITEM_TOGGLED, { itemId, completed });
    },
    { action: "toggleChecklistItem" },
  );
}

export async function addCustomChecklistItem(formData: FormData) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      const name = formData.get("name") as string;
      const categoryId = formData.get("categoryId") as string;
      const year = new Date().getFullYear();

      if (!name?.trim()) throw new Error("Name is required");

      const { error } = await supabase.from("member_custom_checklist_items").insert({
        user_id: user.id,
        category_id: categoryId,
        name: name.trim(),
        completed: false,
        year,
      });

      if (error) throw error;

      invalidate.memberChecklist();
      track(user.id, EVENTS.CUSTOM_CHECKLIST_ITEM_ADDED, { categoryId });
    },
    { action: "addCustomChecklistItem" },
  );
}

export async function deleteCustomChecklistItem(itemId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase
        .from("member_custom_checklist_items")
        .delete()
        .eq("id", itemId)
        .eq("user_id", user.id);

      if (error) throw error;

      invalidate.memberChecklist();
      track(user.id, EVENTS.CUSTOM_CHECKLIST_ITEM_DELETED, { itemId });
    },
    { action: "deleteCustomChecklistItem" },
  );
}

export async function toggleCustomChecklistItem(itemId: string, completed: boolean) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase
        .from("member_custom_checklist_items")
        .update({ completed, updated_at: new Date().toISOString() })
        .eq("id", itemId)
        .eq("user_id", user.id);

      if (error) throw error;

      invalidate.memberChecklist();
      track(user.id, EVENTS.CHECKLIST_ITEM_TOGGLED, { itemId, completed, isCustom: true });
    },
    { action: "toggleCustomChecklistItem" },
  );
}
