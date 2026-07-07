import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import {
  memberCustomPackingItems,
  memberPackingItems,
  packingListCategories,
  packingListItems,
} from "@playa-os/db/schema";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

const addCustomItemSchema = z.object({
  name: z.string().min(1, "Name is required").max(200),
  categoryId: z.string().uuid("Invalid category ID"),
  notes: z.string().nullish(),
});

/**
 * Map legacy packing statuses to the new set during the deploy window, before
 * migration 20260617050000 normalizes existing rows: review → need, camp_has → have.
 * Keeps the response from ever returning an unknown status.
 */
function normalizeStatus(status: string): string {
  if (status === "review") return "need";
  if (status === "camp_has") return "have";
  return status;
}

/**
 * GET /api/member/packing
 * Returns the merged packing list: default items (with member status) + custom items.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const orgId = user.orgId;
    const year = await getActiveCampYear(orgId);

    // Fetch categories, default items, member progress, and custom items in parallel
    const [categoriesData, itemsData, memberItemsData, customItemsData] = await Promise.all([
      dbAdmin.query.packingListCategories.findMany({
        columns: { id: true, name: true, sortOrder: true },
        where: eq(packingListCategories.orgId, orgId),
        orderBy: [asc(packingListCategories.sortOrder)],
      }),
      dbAdmin.query.packingListItems.findMany({
        columns: { id: true, categoryId: true, name: true, notes: true, sortOrder: true },
        where: eq(packingListItems.orgId, orgId),
        orderBy: [asc(packingListItems.sortOrder)],
      }),
      dbAdmin.query.memberPackingItems.findMany({
        columns: { itemId: true, status: true, memberNotes: true },
        where: and(
          eq(memberPackingItems.userId, user.id),
          eq(memberPackingItems.year, year),
          eq(memberPackingItems.orgId, orgId),
        ),
      }),
      dbAdmin.query.memberCustomPackingItems.findMany({
        columns: { id: true, categoryId: true, name: true, status: true, notes: true },
        where: and(
          eq(memberCustomPackingItems.userId, user.id),
          eq(memberCustomPackingItems.year, year),
          eq(memberCustomPackingItems.orgId, orgId),
        ),
      }),
    ]);

    // Build status map
    const statusMap = new Map(
      memberItemsData.map((mi) => [mi.itemId, { status: normalizeStatus(mi.status), notes: mi.memberNotes }]),
    );

    // Merge default items with status
    const defaultItems = itemsData.map((item) => {
      const memberData = statusMap.get(item.id);
      return {
        id: item.id,
        categoryId: item.categoryId,
        name: item.name,
        notes: item.notes,
        sortOrder: item.sortOrder ?? 0,
        status: memberData?.status ?? "need",
        memberNotes: memberData?.notes ?? null,
        isCustom: false,
      };
    });

    // Map custom items
    const customItems = customItemsData.map((item) => ({
      id: item.id,
      categoryId: item.categoryId,
      name: item.name,
      notes: item.notes,
      sortOrder: 999,
      status: normalizeStatus(item.status),
      memberNotes: null,
      isCustom: true,
    }));

    const categories = categoriesData.map((c) => ({
      id: c.id,
      name: c.name,
      sortOrder: c.sortOrder ?? 0,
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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const body = await request.json();
    const validated = addCustomItemSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { name, categoryId, notes } = validated.data;
    const orgId = user.orgId;
    const year = await getActiveCampYear(orgId);

    const [inserted] = await dbAdmin
      .insert(memberCustomPackingItems)
      .values({
        userId: user.id,
        categoryId,
        name: name.trim(),
        status: "need",
        notes: notes ?? null,
        year,
        orgId,
      })
      .returning({ id: memberCustomPackingItems.id });

    return apiSuccess({ id: inserted.id, status: "need" }, 201);
  } catch (error) {
    logError(error, { action: "member/packing" });
    return apiError("Failed to add custom item", 500);
  }
}
