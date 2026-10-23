"use server";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

export async function createCategory(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { packing } = await requirePlayaosAdmin();

      const name = formData.get("name") as string;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

      await packing.createCategory({ name, sortOrder });

      invalidate.adminPackingList();
    },
    { action: "createCategory" },
  );
}

export async function updateCategory(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { packing } = await requirePlayaosAdmin();

      const id = formData.get("id") as string;
      const name = formData.get("name") as string;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

      await packing.updateCategory(id, { name, sortOrder });

      invalidate.adminPackingList();
    },
    { action: "updateCategory" },
  );
}

export async function deleteCategory(categoryId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { packing } = await requirePlayaosAdmin();

      await packing.deleteCategory(categoryId);

      invalidate.adminPackingList();
    },
    { action: "deleteCategory" },
  );
}

export async function createItem(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { packing } = await requirePlayaosAdmin();

      const categoryId = formData.get("categoryId") as string;
      const name = formData.get("name") as string;
      const notes = (formData.get("notes") as string) || null;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

      await packing.createItem({ categoryId, name, notes, sortOrder });

      invalidate.adminPackingList();
    },
    { action: "createItem" },
  );
}

export async function updateItem(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { packing } = await requirePlayaosAdmin();

      const id = formData.get("id") as string;
      const categoryId = formData.get("categoryId") as string;
      const name = formData.get("name") as string;
      const notes = (formData.get("notes") as string) || null;
      const sortOrder = parseInt(formData.get("sortOrder") as string, 10) || 0;

      await packing.updateItem(id, { categoryId, name, notes, sortOrder });

      invalidate.adminPackingList();
    },
    { action: "updateItem" },
  );
}

export async function deleteItem(itemId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { packing } = await requirePlayaosAdmin();

      await packing.deleteItem(itemId);

      invalidate.adminPackingList();
    },
    { action: "deleteItem" },
  );
}
