"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import type { PackingPriority, PackingStatus } from "@/lib/contracts/packing-list";
import { ActionError, ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { globalBackend } from "@/lib/playaos/flag";
import { parsePageScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { createClient } from "@/lib/supabase/server";

// Under PLAYAOS_BACKEND=playaos every action goes through PlayaOS v1 `/packing*`
// (ADR-103 D6 swap). Item ids are the opaque ids the page got from
// `memberPacking.getList()`, and categories are identified by name.
//
// `updateItemStatus` takes the scope the page read the list for as its first argument; the page binds
// it (#2509 review round 5), so a status lands in the event the member looked at. Personal items have
// no event scope in PlayaOS, so adding and deleting them take none.

export async function updateItemStatus(
  rendered: unknown,
  itemId: string,
  status: PackingStatus,
  isCustom = false,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const scope = parsePageScope(rendered);
      if (globalBackend() === "playaos") {
        const { domains, member } = await requirePlayaosMember();
        // The pair the page rendered, year included (r4560677994).
        await domains.memberPacking.setStatus(itemId, status, undefined, scope);
        invalidate.memberPacking();
        track(member.id, EVENTS.PACKING_ITEM_UPDATED, { itemId, status, isCustom });
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();

      const year = new Date().getFullYear();

      if (isCustom) {
        // Update custom item
        const { error } = await supabase
          .from("member_custom_packing_items")
          .update({ status, updated_at: new Date().toISOString() })
          .eq("id", itemId)
          .eq("user_id", user.id);

        if (error) throw new ActionError(error.message, "DATABASE");
      } else {
        // Upsert member packing item status
        const { error } = await supabase.from("member_packing_items").upsert(
          {
            user_id: user.id,
            item_id: itemId,
            status,
            year,
            updated_at: new Date().toISOString(),
          },
          {
            onConflict: "user_id,item_id,year",
          },
        );

        if (error) throw new ActionError(error.message, "DATABASE");
      }

      invalidate.memberPacking();
      track(user.id, EVENTS.PACKING_ITEM_UPDATED, { itemId, status, isCustom });
    },
    { action: "updateItemStatus" },
  );
}

export async function addCustomItem(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const name = formData.get("name") as string;
      const categoryId = formData.get("categoryId") as string;
      const priority = (formData.get("priority") as PackingPriority) || "nice";
      const notes = (formData.get("notes") as string) || null;
      const year = new Date().getFullYear();

      if (!name?.trim()) throw new ValidationError("Name is required");

      if (globalBackend() === "playaos") {
        // PlayaOS personal items have no priority; the field is dropped.
        const { domains, member } = await requirePlayaosMember();
        await domains.memberPacking.addPersonalItem({ name: name.trim(), category: categoryId, notes });
        invalidate.memberPacking();
        track(member.id, EVENTS.CUSTOM_PACKING_ITEM_ADDED, { categoryId });
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase.from("member_custom_packing_items").insert({
        user_id: user.id,
        category_id: categoryId,
        name: name.trim(),
        priority,
        status: "need",
        notes,
        year,
      });

      if (error) throw new ActionError(error.message, "DATABASE");

      invalidate.memberPacking();
      track(user.id, EVENTS.CUSTOM_PACKING_ITEM_ADDED, { categoryId });
    },
    { action: "addCustomItem" },
  );
}

export async function deleteCustomItem(itemId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        const { domains, member } = await requirePlayaosMember();
        await domains.memberPacking.removePersonalItem(itemId);
        invalidate.memberPacking();
        track(member.id, EVENTS.CUSTOM_PACKING_ITEM_DELETED, { itemId });
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase
        .from("member_custom_packing_items")
        .delete()
        .eq("id", itemId)
        .eq("user_id", user.id);

      if (error) throw new ActionError(error.message, "DATABASE");

      invalidate.memberPacking();
      track(user.id, EVENTS.CUSTOM_PACKING_ITEM_DELETED, { itemId });
    },
    { action: "deleteCustomItem" },
  );
}
