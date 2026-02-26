import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";

const updateStatusSchema = z.object({
  status: z.enum(["review", "camp_has", "have", "need", "packed"]),
  isCustom: z.boolean().default(false),
});

/**
 * PATCH /api/member/packing/:id
 * Updates the check-off status of a packing item (default or custom).
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: itemId } = await params;
    const body = await request.json();
    const validated = updateStatusSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { status, isCustom } = validated.data;
    const year = new Date().getFullYear();

    if (isCustom) {
      const { error: updateError } = await supabase
        .from("member_custom_packing_items")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", itemId)
        .eq("user_id", user.id);

      if (updateError) {
        return apiError("Failed to update custom item", 500);
      }
    } else {
      const { error: upsertError } = await supabase.from("member_packing_items").upsert(
        {
          user_id: user.id,
          item_id: itemId,
          status,
          year,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,item_id,year" },
      );

      if (upsertError) {
        return apiError("Failed to update item status", 500);
      }
    }

    return apiSuccess({ id: itemId, status });
  } catch (error) {
    logError(error, { action: "member/packing" });
    return apiError("Failed to update packing item", 500);
  }
}

/**
 * DELETE /api/member/packing/:id
 * Deletes a custom packing item. Only custom items can be deleted.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: itemId } = await params;

    const { error: deleteError } = await supabase
      .from("member_custom_packing_items")
      .delete()
      .eq("id", itemId)
      .eq("user_id", user.id);

    if (deleteError) {
      return apiError("Failed to delete custom item", 500);
    }

    return apiSuccess({ deleted: true });
  } catch (error) {
    logError(error, { action: "member/packing" });
    return apiError("Failed to delete packing item", 500);
  }
}
