"use server";

import { dbAdmin } from "@playa-os/db/client";
import { memberCustomPackingItems, memberPackingItems, type PackingItemStatusValue } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

export type PackingStatus = PackingItemStatusValue;

export async function updateItemStatus(itemId: string, status: PackingStatus, isCustom = false) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();
      const year = await getActiveCampYear(orgId);

      if (isCustom) {
        // Update custom item
        await dbAdmin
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
        await dbAdmin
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
      const notes = (formData.get("notes") as string) || null;
      const year = await getActiveCampYear(orgId);

      if (!name?.trim()) throw new ValidationError("Name is required");

      await dbAdmin.insert(memberCustomPackingItems).values({
        userId: profileId,
        categoryId,
        name: name.trim(),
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

      await dbAdmin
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
