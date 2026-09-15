"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  createPackingCampItem,
  createPackingCategory,
  deletePackingCampItem,
  deletePackingCategory,
  updatePackingCampItem,
  updatePackingCategory,
} from "@playa-os/portal-data/queries/packing-camp";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

export async function createCategory(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const name = formData.get("name") as string;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;
      await createPackingCategory(orgId, { name, sortOrder });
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
      await updatePackingCategory(orgId, id, { name, sortOrder });
      invalidate.adminPackingList();
    },
    { action: "updateCategory" },
  );
}

export async function deleteCategory(categoryId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      await deletePackingCategory(orgId, categoryId);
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
      const notes = (formData.get("notes") as string) || null;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;
      await createPackingCampItem(orgId, { categoryId, name, notes, sortOrder });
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
      const notes = (formData.get("notes") as string) || null;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;
      await updatePackingCampItem(orgId, id, { categoryId, name, notes, sortOrder });
      invalidate.adminPackingList();
    },
    { action: "updateItem" },
  );
}

export async function deleteItem(itemId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      await deletePackingCampItem(orgId, itemId);
      invalidate.adminPackingList();
    },
    { action: "deleteItem" },
  );
}
