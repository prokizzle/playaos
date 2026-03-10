"use server";

import { and, eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { packingListCategories, packingListItems } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

export async function createCategory(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const name = formData.get("name") as string;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

      await db.insert(packingListCategories).values({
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

      await db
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

      await db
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
      const name = formData.get("name") as string;
      const priority = formData.get("priority") as string;
      const notes = (formData.get("notes") as string) || null;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

      await db.insert(packingListItems).values({
        categoryId,
        name,
        priority,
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
      const name = formData.get("name") as string;
      const priority = formData.get("priority") as string;
      const notes = (formData.get("notes") as string) || null;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

      await db
        .update(packingListItems)
        .set({
          categoryId,
          name,
          priority,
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

      await db.delete(packingListItems).where(and(eq(packingListItems.id, itemId), eq(packingListItems.orgId, orgId)));

      invalidate.adminPackingList();
    },
    { action: "deleteItem" },
  );
}
