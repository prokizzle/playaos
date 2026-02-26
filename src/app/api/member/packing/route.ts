import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";

const addCustomItemSchema = z.object({
  name: z.string().min(1, "Name is required").max(200),
  categoryId: z.string().uuid("Invalid category ID"),
  priority: z.enum(["must", "nice", "optional", "na"]).default("nice"),
  notes: z.string().nullish(),
});

/**
 * GET /api/member/packing
 * Returns the merged packing list: default items (with member status) + custom items.
 */
export async function GET(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const year = new Date().getFullYear();

    // Fetch categories, default items, member progress, and custom items in parallel
    const [categoriesRes, itemsRes, memberItemsRes, customItemsRes] = await Promise.all([
      supabase.from("packing_list_categories").select("id, name, sort_order").order("sort_order"),
      supabase
        .from("packing_list_items")
        .select("id, category_id, name, priority, notes, sort_order")
        .order("sort_order"),
      supabase
        .from("member_packing_items")
        .select("item_id, status, member_notes")
        .eq("user_id", user.id)
        .eq("year", year),
      supabase
        .from("member_custom_packing_items")
        .select("id, category_id, name, priority, status, notes")
        .eq("user_id", user.id)
        .eq("year", year),
    ]);

    if (categoriesRes.error) throw categoriesRes.error;
    if (itemsRes.error) throw itemsRes.error;
    if (memberItemsRes.error) throw memberItemsRes.error;
    if (customItemsRes.error) throw customItemsRes.error;

    // Build status map
    const statusMap = new Map(
      (memberItemsRes.data ?? []).map((mi) => [mi.item_id, { status: mi.status, notes: mi.member_notes }]),
    );

    // Merge default items with status
    const defaultItems = (itemsRes.data ?? []).map((item) => {
      const memberData = statusMap.get(item.id);
      return {
        id: item.id,
        categoryId: item.category_id,
        name: item.name,
        priority: item.priority,
        notes: item.notes,
        sortOrder: item.sort_order ?? 0,
        status: memberData?.status ?? "review",
        memberNotes: memberData?.notes ?? null,
        isCustom: false,
      };
    });

    // Map custom items
    const customItems = (customItemsRes.data ?? []).map((item) => ({
      id: item.id,
      categoryId: item.category_id,
      name: item.name,
      priority: item.priority,
      notes: item.notes,
      sortOrder: 999,
      status: item.status,
      memberNotes: null,
      isCustom: true,
    }));

    const categories = (categoriesRes.data ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      sortOrder: c.sort_order ?? 0,
    }));

    return apiSuccess({
      categories,
      items: [...defaultItems, ...customItems],
      year,
    });
  } catch (error) {
    logError(error, { action: "member/packing" });
    return apiError("Failed to fetch packing list", 500);
  }
}

/**
 * POST /api/member/packing
 * Adds a custom packing item for the authenticated member.
 */
export async function POST(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = addCustomItemSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { name, categoryId, priority, notes } = validated.data;
    const year = new Date().getFullYear();

    const { data, error: insertError } = await supabase
      .from("member_custom_packing_items")
      .insert({
        user_id: user.id,
        category_id: categoryId,
        name: name.trim(),
        priority,
        status: "need",
        notes: notes ?? null,
        year,
      })
      .select("id")
      .single();

    if (insertError) {
      return apiError("Failed to add custom item", 500);
    }

    return apiSuccess({ id: data.id, status: "need" }, 201);
  } catch (error) {
    logError(error, { action: "member/packing" });
    return apiError("Failed to add custom item", 500);
  }
}
