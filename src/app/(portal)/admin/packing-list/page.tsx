import { createServiceClient } from "@/lib/supabase/server";

import { PackingListAdmin } from "./packing-list-admin";

interface Category {
  id: string;
  name: string;
  sort_order: number;
}

interface Item {
  id: string;
  category_id: string;
  name: string;
  priority: string | null;
  notes: string | null;
  sort_order: number;
}

export default async function AdminPackingListPage() {
  const supabase = await createServiceClient();

  // Get all categories
  const { data: categoriesData } = await supabase
    .from("packing_list_categories")
    .select("id, name, sort_order")
    .order("sort_order");
  const categories: Category[] = (categoriesData ?? []).map((c) => ({
    ...c,
    sort_order: c.sort_order ?? 0,
  }));

  // Get all items with category info
  const { data: itemsData } = await supabase
    .from("packing_list_items")
    .select("id, category_id, name, priority, notes, sort_order")
    .order("sort_order");
  const items: Item[] = (itemsData ?? []).map((i) => ({
    ...i,
    sort_order: i.sort_order ?? 0,
  }));

  // Count usage per item
  const { data: usageCountsData } = await supabase
    .from("member_packing_items")
    .select("item_id")
    .neq("status", "review");

  const usageMap = new Map<string, number>();
  (usageCountsData ?? []).forEach((u) => {
    usageMap.set(u.item_id, (usageMap.get(u.item_id) || 0) + 1);
  });

  const itemsWithUsage = items.map((item) => ({
    ...item,
    usage_count: usageMap.get(item.id) || 0,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Packing List</h1>
        <p className="text-base-content/60">Manage default packing list items for all members</p>
      </div>

      <PackingListAdmin categories={categories} items={itemsWithUsage} />
    </div>
  );
}
