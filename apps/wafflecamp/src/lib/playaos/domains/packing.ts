import type { PackingCampAdminList, PlayaOSClient } from "@playaos/api-client";

import { NotFoundError } from "@/lib/errors/errors";
import { unwrapMutation } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";

export interface PackingCategoryRow {
  id: string;
  name: string;
  sort_order: number;
}

export interface PackingItemRow {
  id: string;
  category_id: string;
  name: string;
  notes: string | null;
  sort_order: number;
  usage_count: number;
}

export interface PackingAdminPageData {
  categories: PackingCategoryRow[];
  items: PackingItemRow[];
}

export interface PackingDomain {
  getAdminPageData(): Promise<PackingAdminPageData>;
  createCategory(input: PackingCategoryInput): Promise<void>;
  updateCategory(id: string, input: PackingCategoryInput): Promise<void>;
  deleteCategory(id: string): Promise<void>;
  createItem(input: PackingItemInput): Promise<void>;
  updateItem(id: string, input: PackingItemInput): Promise<void>;
  deleteItem(id: string): Promise<void>;
}

export interface PackingCategoryInput {
  name: string;
  sortOrder: number;
}

export interface PackingItemInput extends PackingCategoryInput {
  categoryId: string;
  notes: string | null;
}

function fromApiPacking(data: PackingCampAdminList): PackingAdminPageData {
  return {
    categories: data.categories.map((category) => ({
      id: category.id,
      name: category.name,
      sort_order: category.sortOrder,
    })),
    items: data.items.map((item) => ({
      id: item.id,
      category_id: item.categoryId,
      name: item.name,
      notes: item.notes,
      sort_order: item.sortOrder,
      usage_count: item.usageCount,
    })),
  };
}

function playaosPacking(getClient: () => PlayaOSClient): PackingDomain {
  async function saveItem(input: PackingItemInput, id?: string) {
    const client = getClient();
    const data = await client.packing.campItems.list();
    const category = data.categories.find((row) => row.id === input.categoryId);
    if (!category) throw new NotFoundError("Packing category", input.categoryId);
    const item = id ? data.items.find((row) => row.id === id) : undefined;
    if (id && !item) throw new NotFoundError("Packing item", id);
    await client.packing.campItems.upsert({
      slug: item?.slug ?? `camp:${crypto.randomUUID()}`,
      category: category.name,
      name: input.name,
      notes: input.notes,
      sortOrder: input.sortOrder,
    });
  }

  return {
    async getAdminPageData() {
      return fromApiPacking(await getClient().packing.campItems.list());
    },
    async createCategory(input) {
      await getClient().packing.campItems.createCategory(input);
    },
    async updateCategory(id, input) {
      await getClient().packing.campItems.updateCategory(id, input);
    },
    async deleteCategory(id) {
      await getClient().packing.campItems.removeCategory(id);
    },
    async createItem(input) {
      await saveItem(input);
    },
    async updateItem(id, input) {
      await saveItem(input, id);
    },
    async deleteItem(id) {
      const client = getClient();
      const data = await client.packing.campItems.list();
      const item = data.items.find((row) => row.id === id);
      if (!item) throw new NotFoundError("Packing item", id);
      await client.packing.campItems.remove(item.slug);
    },
  };
}

function legacyPacking(): PackingDomain {
  return {
    async createCategory(input) {
      unwrapMutation(
        await createServiceClient().from("packing_list_categories").insert({
          name: input.name,
          sort_order: input.sortOrder,
        }),
      );
    },
    async updateCategory(id, input) {
      unwrapMutation(
        await createServiceClient()
          .from("packing_list_categories")
          .update({ name: input.name, sort_order: input.sortOrder })
          .eq("id", id),
      );
    },
    async deleteCategory(id) {
      unwrapMutation(await createServiceClient().from("packing_list_categories").delete().eq("id", id));
    },
    async createItem(input) {
      unwrapMutation(
        await createServiceClient().from("packing_list_items").insert({
          category_id: input.categoryId,
          name: input.name,
          notes: input.notes,
          sort_order: input.sortOrder,
        }),
      );
    },
    async updateItem(id, input) {
      unwrapMutation(
        await createServiceClient()
          .from("packing_list_items")
          .update({
            category_id: input.categoryId,
            name: input.name,
            notes: input.notes,
            sort_order: input.sortOrder,
          })
          .eq("id", id),
      );
    },
    async deleteItem(id) {
      unwrapMutation(await createServiceClient().from("packing_list_items").delete().eq("id", id));
    },
    async getAdminPageData() {
      const supabase = createServiceClient();
      const [categoriesResult, itemsResult, usageResult] = await Promise.all([
        supabase.from("packing_list_categories").select("id, name, sort_order").order("sort_order"),
        supabase.from("packing_list_items").select("id, category_id, name, notes, sort_order").order("sort_order"),
        supabase.from("member_packing_items").select("item_id").neq("status", "review"),
      ]);

      for (const [result, action] of [
        [categoriesResult, "adminPackingListCategories"],
        [itemsResult, "adminPackingListItems"],
        [usageResult, "adminPackingListUsage"],
      ] as const) {
        if (result.error) {
          logError(result.error, { action });
          throw new Error(`Failed to load packing list: ${result.error.message}`);
        }
      }

      const usageByItem = new Map<string, number>();
      for (const row of usageResult.data ?? []) {
        usageByItem.set(row.item_id, (usageByItem.get(row.item_id) ?? 0) + 1);
      }

      return {
        categories: (categoriesResult.data ?? []).map((category) => ({
          id: category.id,
          name: category.name,
          sort_order: category.sort_order ?? 0,
        })),
        items: (itemsResult.data ?? []).map((item) => ({
          id: item.id,
          category_id: item.category_id,
          name: item.name,
          notes: item.notes,
          sort_order: item.sort_order ?? 0,
          usage_count: usageByItem.get(item.id) ?? 0,
        })),
      };
    },
  };
}

export function buildPackingDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("packing"),
): PackingDomain {
  return backend === "playaos" ? playaosPacking(getClient) : legacyPacking();
}
