"use server";

import { dbAdmin } from "@playa-os/db/client";
import { packingListCategories, packingListItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

async function assertCategoryBelongsToOrg(categoryId: string, orgId: string): Promise<void> {
  if (!categoryId) {
    throw new ValidationError("categoryId is required");
  }
  const row = await dbAdmin.query.packingListCategories.findFirst({
    where: and(eq(packingListCategories.id, categoryId), eq(packingListCategories.orgId, orgId)),
    columns: { id: true },
  });
  if (!row) {
    throw new NotFoundError("Packing list category", categoryId);
  }
}

export async function createCategory(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const name = formData.get("name") as string;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

      await dbAdmin.insert(packingListCategories).values({
        name,
        sortOrder,
        orgId,
      });

      invalidate.adminPackingList();
    },
    { action: "createCategory" },
  );
}

export async function updateCategory(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const id = formData.get("id") as string;
      const name = formData.get("name") as string;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

      await dbAdmin
        .update(packingListCategories)
        .set({ name, sortOrder })
        .where(and(eq(packingListCategories.id, id), eq(packingListCategories.orgId, orgId)));

      invalidate.adminPackingList();
    },
    { action: "updateCategory" },
  );
}

export async function deleteCategory(categoryId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // Server-side guard so UI check can't be bypassed: refuse to delete a
      // category that still has items in it.
      const existingItem = await dbAdmin.query.packingListItems.findFirst({
        where: and(eq(packingListItems.categoryId, categoryId), eq(packingListItems.orgId, orgId)),
        columns: { id: true },
      });
      if (existingItem) {
        throw new ConflictError("Cannot delete a category that still has items");
      }

      await dbAdmin
        .delete(packingListCategories)
        .where(and(eq(packingListCategories.id, categoryId), eq(packingListCategories.orgId, orgId)));

      invalidate.adminPackingList();
    },
    { action: "deleteCategory" },
  );
}

export async function createItem(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const categoryId = formData.get("categoryId") as string;
      // Validate categoryId belongs to caller's org before writing — prevents
      // crafted requests from inserting items linked to another tenant's
      // category.
      await assertCategoryBelongsToOrg(categoryId, orgId);

      const name = formData.get("name") as string;
      const notes = (formData.get("notes") as string) || null;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

      await dbAdmin.insert(packingListItems).values({
        categoryId,
        name,
        notes,
        sortOrder,
        orgId,
      });

      invalidate.adminPackingList();
    },
    { action: "createItem" },
  );
}

export async function updateItem(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const id = formData.get("id") as string;
      const categoryId = formData.get("categoryId") as string;
      await assertCategoryBelongsToOrg(categoryId, orgId);

      const name = formData.get("name") as string;
      const notes = (formData.get("notes") as string) || null;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

      await dbAdmin
        .update(packingListItems)
        .set({
          categoryId,
          name,
          notes,
          sortOrder,
        })
        .where(and(eq(packingListItems.id, id), eq(packingListItems.orgId, orgId)));

      invalidate.adminPackingList();
    },
    { action: "updateItem" },
  );
}

export async function deleteItem(itemId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await dbAdmin
        .delete(packingListItems)
        .where(and(eq(packingListItems.id, itemId), eq(packingListItems.orgId, orgId)));

      invalidate.adminPackingList();
    },
    { action: "deleteItem" },
  );
}
