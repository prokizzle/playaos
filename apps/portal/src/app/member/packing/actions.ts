"use server";

import { db } from "@playa-os/db/client";
import { memberCustomPackingItems, memberPackingItems } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

export type PackingStatus = "review" | "camp_has" | "have" | "need" | "packed";
export type Priority = "must" | "nice" | "optional" | "na";

export async function updateItemStatus(itemId: string, status: PackingStatus, isCustom = false) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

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

      invalidate.memberPacking();
      track(profileId, EVENTS.PACKING_ITEM_UPDATED, { itemId, status, isCustom });
    },
    { action: "updateItemStatus" },
  );
}

export async function addCustomItem(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();

      const name = formData.get("name") as string;
      const categoryId = formData.get("categoryId") as string;
      const priority = (formData.get("priority") as Priority) || "nice";
      const notes = (formData.get("notes") as string) || null;
      const year = new Date().getFullYear();

      if (!name?.trim()) throw new ValidationError("Name is required");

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

      invalidate.memberPacking();
      track(profileId, EVENTS.CUSTOM_PACKING_ITEM_ADDED, { categoryId });
    },
    { action: "addCustomItem" },
  );
}

export async function deleteCustomItem(itemId: string) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();

      await db
        .delete(memberCustomPackingItems)
        .where(
          and(
            eq(memberCustomPackingItems.id, itemId),
            eq(memberCustomPackingItems.userId, profileId),
            eq(memberCustomPackingItems.orgId, orgId),
          ),
        );

      invalidate.memberPacking();
      track(profileId, EVENTS.CUSTOM_PACKING_ITEM_DELETED, { itemId });
    },
    { action: "deleteCustomItem" },
  );
}
