import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import { getPlayaosBearerMember } from "@/lib/playaos/request";

import { playaosPackingError } from "../playaos-errors";
import { packingWriteContext, packingWriteContextSchema, rejectPackingContext } from "../write-context";

const updateStatusSchema = z.object({
  writeContext: packingWriteContextSchema.optional(),
  status: z.enum(["review", "camp_has", "have", "need", "nope", "packed"]),
  isCustom: z.boolean().default(false),
});

/**
 * PATCH /api/member/packing/:id
 * Updates the check-off status of a packing item (default or custom).
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (globalBackend() === "playaos") {
    // PlayaOS v1 `/packing/items/status` (ADR-103 D6 swap). `id` is the opaque id from GET.
    try {
      const auth = await getPlayaosBearerMember(request);
      if (!auth) return apiError("Unauthorized", 401);
      const { id: itemId } = await params;
      const validated = updateStatusSchema.safeParse(await request.json());
      if (!validated.success) {
        return apiError(validated.error.issues[0].message, 400);
      }
      const context = validated.data.writeContext;
      if (context) {
        const { year } = await auth.domains.memberPacking.getList({ eventId: context.eventId });
        const rejected = rejectPackingContext(
          context,
          packingWriteContext(auth.member.id, "playaos", year, context.eventId),
        );
        if (rejected) return rejected;
        // The event the list was read for travels with the write, so PlayaOS validates it again. A
        // context without one (an older client) makes exactly the year-only call it always made.
        if (context.eventId === undefined) {
          await auth.domains.memberPacking.setStatus(itemId, validated.data.status, context.year);
        } else {
          await auth.domains.memberPacking.setStatus(itemId, validated.data.status, context.year, {
            eventId: context.eventId,
          });
        }
      } else {
        await auth.domains.memberPacking.setStatus(itemId, validated.data.status);
      }
      return apiSuccess({ id: itemId, status: validated.data.status });
    } catch (error) {
      return playaosPackingError(error, "Failed to update packing item");
    }
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: itemId } = await params;
    const body = await request.json();
    const validated = updateStatusSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { status, isCustom } = validated.data;
    const year = new Date().getFullYear();
    const rejected = rejectPackingContext(validated.data.writeContext, packingWriteContext(user.id, "legacy", year));
    if (rejected) return rejected;

    if (isCustom) {
      let update = supabase
        .from("member_custom_packing_items")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", itemId)
        .eq("user_id", user.id);
      if (validated.data.writeContext) update = update.eq("year", validated.data.writeContext.year);
      const updateResult = validated.data.writeContext ? await update.select("id").maybeSingle() : await update;
      const { error: updateError } = updateResult;

      if (updateError) {
        return apiError("Failed to update custom item", 500);
      }
      if (validated.data.writeContext && !updateResult.data)
        return apiError("Packing item not found in this context", 404);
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
  if (globalBackend() === "playaos") {
    try {
      const auth = await getPlayaosBearerMember(request);
      if (!auth) return apiError("Unauthorized", 401);
      const body = await request.text();
      const validated = z
        .object({ writeContext: packingWriteContextSchema.optional() })
        .safeParse(body ? JSON.parse(body) : {});
      if (!validated.success) return apiError("Invalid packing delete context", 400);
      const context = validated.data.writeContext;
      if (context) {
        const { year } = await auth.domains.memberPacking.getList({ eventId: context.eventId });
        const rejected = rejectPackingContext(
          context,
          packingWriteContext(auth.member.id, "playaos", year, context.eventId),
        );
        if (rejected) return rejected;
      }
      await auth.domains.memberPacking.removePersonalItem((await params).id);
      return apiSuccess({ deleted: true });
    } catch (error) {
      return playaosPackingError(error, "Failed to delete packing item");
    }
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { id: itemId } = await params;
    const body = await request.text();
    const validated = z
      .object({ writeContext: packingWriteContextSchema.optional() })
      .safeParse(body ? JSON.parse(body) : {});
    if (!validated.success) return apiError("Invalid packing delete context", 400);
    const rejected = rejectPackingContext(
      validated.data.writeContext,
      packingWriteContext(user.id, "legacy", new Date().getFullYear()),
    );
    if (rejected) return rejected;

    let deletion = supabase.from("member_custom_packing_items").delete().eq("id", itemId).eq("user_id", user.id);
    if (validated.data.writeContext) deletion = deletion.eq("year", validated.data.writeContext.year);
    const deleteResult = validated.data.writeContext ? await deletion.select("id").maybeSingle() : await deletion;
    const { error: deleteError } = deleteResult;

    if (deleteError) {
      return apiError("Failed to delete custom item", 500);
    }
    if (validated.data.writeContext && !deleteResult.data)
      return apiError("Packing item not found in this context", 404);

    return apiSuccess({ deleted: true });
  } catch (error) {
    if (error instanceof SyntaxError) return apiError("Invalid JSON body", 400);
    logError(error, { action: "member/packing" });
    return apiError("Failed to delete packing item", 500);
  }
}
