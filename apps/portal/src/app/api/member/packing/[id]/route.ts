import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { memberCustomPackingItems, memberPackingItems, PACKING_ITEM_STATUSES } from "@playa-os/db/schema";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const updateStatusSchema = z.object({
  status: z.enum(PACKING_ITEM_STATUSES),
  isCustom: z.boolean().default(false),
});

/**
 * PATCH /api/member/packing/:id
 * Updates the check-off status of a packing item (default or custom).
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const { id: itemId } = await params;
    const body = await request.json();
    const validated = updateStatusSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { status, isCustom } = validated.data;
    const orgId = user.orgId;
    const year = await getActiveCampYear(orgId);

    if (isCustom) {
      await dbAdmin
        .update(memberCustomPackingItems)
        .set({ status, updatedAt: new Date().toISOString() })
        .where(
          and(
            eq(memberCustomPackingItems.id, itemId),
            eq(memberCustomPackingItems.userId, user.id),
            eq(memberCustomPackingItems.orgId, orgId),
          ),
        );
    } else {
      // Upsert: insert or update on conflict
      await dbAdmin
        .insert(memberPackingItems)
        .values({
          userId: user.id,
          itemId,
          status,
          year,
          updatedAt: new Date().toISOString(),
          orgId,
        })
        .onConflictDoUpdate({
          target: [memberPackingItems.userId, memberPackingItems.itemId, memberPackingItems.year],
          set: {
            status,
            updatedAt: new Date().toISOString(),
          },
        });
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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const { id: itemId } = await params;
    const orgId = user.orgId;

    await dbAdmin
      .delete(memberCustomPackingItems)
      .where(
        and(
          eq(memberCustomPackingItems.id, itemId),
          eq(memberCustomPackingItems.userId, user.id),
          eq(memberCustomPackingItems.orgId, orgId),
        ),
      );

    return apiSuccess({ deleted: true });
  } catch (error) {
    logError(error, { action: "member/packing" });
    return apiError("Failed to delete packing item", 500);
  }
}
