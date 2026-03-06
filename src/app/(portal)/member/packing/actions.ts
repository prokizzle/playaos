"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { memberCustomPackingItems, memberPackingItems } from "@/lib/drizzle/schema/schema";

export type PackingStatus = "review" | "camp_has" | "have" | "need" | "packed";
export type Priority = "must" | "nice" | "optional" | "na";

export async function updateItemStatus(itemId: string, status: PackingStatus, isCustom = false) {
  const { profileId, orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  try {
    if (isCustom) {
      // Update custom item
      await db
        .update(memberCustomPackingItems)
        .set({ status, updatedAt: new Date().toISOString() })
        .where(
          and(
            eq(memberCustomPackingItems.id, itemId),
            eq(memberCustomPackingItems.userId, profileId),
            eq(memberCustomPackingItems.orgId, orgId),
          ),
        );
    } else {
      // Upsert member packing item status
      await db
        .insert(memberPackingItems)
        .values({
          userId: profileId,
          itemId,
          status,
          year,
          updatedAt: new Date().toISOString(),
          orgId,
        })
        .onConflictDoUpdate({
          target: [memberPackingItems.userId, memberPackingItems.itemId, memberPackingItems.year],
          set: { status, updatedAt: new Date().toISOString() },
        });
    }
  } catch (err) {
    return { error: String(err) };
  }

  invalidate.memberPacking();
  track(profileId, EVENTS.PACKING_ITEM_UPDATED, { itemId, status, isCustom });
  return { success: true };
}

export async function addCustomItem(formData: FormData) {
  const { profileId, orgId } = await requireOrgContext();

  const name = formData.get("name") as string;
  const categoryId = formData.get("categoryId") as string;
  const priority = (formData.get("priority") as Priority) || "nice";
  const notes = (formData.get("notes") as string) || null;
  const year = new Date().getFullYear();

  if (!name?.trim()) return { error: "Name is required" };

  try {
    await db.insert(memberCustomPackingItems).values({
      userId: profileId,
      categoryId,
      name: name.trim(),
      priority,
      status: "need",
      notes,
      year,
      orgId,
    });
  } catch (err) {
    return { error: String(err) };
  }

  invalidate.memberPacking();
  track(profileId, EVENTS.CUSTOM_PACKING_ITEM_ADDED, { categoryId });
  return { success: true };
}

export async function deleteCustomItem(itemId: string) {
  const { profileId, orgId } = await requireOrgContext();

  try {
    await db
      .delete(memberCustomPackingItems)
      .where(
        and(
          eq(memberCustomPackingItems.id, itemId),
          eq(memberCustomPackingItems.userId, profileId),
          eq(memberCustomPackingItems.orgId, orgId),
        ),
      );
  } catch (err) {
    return { error: String(err) };
  }

  invalidate.memberPacking();
  track(profileId, EVENTS.CUSTOM_PACKING_ITEM_DELETED, { itemId });
  return { success: true };
}
