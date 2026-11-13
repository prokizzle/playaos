import { redirect } from "next/navigation";

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { PageHeader } from "@/components/page-header";
import { globalBackend } from "@/lib/playaos/flag";
import { loadInSelectedScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { createClient } from "@/lib/supabase/server";

import { addCustomItem, deleteCustomItem, updateItemStatus } from "../packing/actions";
import { ShoppingList } from "./shopping-list";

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

async function loadLegacyShoppingList() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const year = new Date().getFullYear();

  // Get all categories (needed for custom item add form)
  const { data: categoriesData } = await supabase
    .from("packing_list_categories")
    .select("id, name, sort_order")
    .order("sort_order");
  const categories: Category[] = (categoriesData ?? []).map((c) => ({
    ...c,
    sort_order: c.sort_order ?? 0,
  }));

  // Get all default items
  const { data: itemsData } = await supabase
    .from("packing_list_items")
    .select("id, category_id, name, priority, notes, sort_order")
    .order("sort_order");
  const items: Item[] = (itemsData ?? []).map((i) => ({
    ...i,
    sort_order: i.sort_order ?? 0,
  }));

  // Get member's progress on items
  const { data: memberItemsData } = await supabase
    .from("member_packing_items")
    .select("item_id, status")
    .eq("user_id", user.id)
    .eq("year", year);
  const memberItems = memberItemsData ?? [];

  // Get member's custom items
  const { data: customItemsData } = await supabase
    .from("member_custom_packing_items")
    .select("id, category_id, name, priority, status, notes")
    .eq("user_id", user.id)
    .eq("year", year);
  const customItems = customItemsData ?? [];

  // Build status map for quick lookup
  const statusMap = new Map(memberItems.map((mi) => [mi.item_id, mi.status]));

  // Transform items with their status, filter to "need" or "have" (have = recently acquired, still shown)
  const shoppingItems = items
    .map((item) => ({
      ...item,
      status: statusMap.get(item.id) || "review",
      isCustom: false,
    }))
    .filter((item) => item.status === "need" || item.status === "have");

  // Add custom items that are "need" or "have" status
  const shoppingCustomItems = customItems
    .filter((item) => item.status === "need" || item.status === "have")
    .map((item) => ({
      id: item.id,
      category_id: item.category_id,
      name: item.name,
      priority: item.priority,
      notes: item.notes,
      sort_order: 999,
      status: item.status,
      isCustom: true,
    }));

  const allShoppingItems = [...shoppingItems, ...shoppingCustomItems];

  return { categories, allShoppingItems };
}

/** The packing list's need/have items, for the shell's selected event as the packing page reads it. */
async function loadShoppingList() {
  if (globalBackend() !== "playaos") return { ...(await loadLegacyShoppingList()), scope: undefined };
  const { domains } = await requirePlayaosMember();
  const loaded = await loadInSelectedScope(domains, (scope) => domains.memberPacking.getList(scope));
  if (loaded.kind === "pick") return "pick" as const;
  const { categories, items } = loaded.value;
  const allShoppingItems = items.filter((item) => item.status === "need" || item.status === "have");
  return { categories, allShoppingItems, scope: loaded.scope };
}

export default async function MemberShoppingPage() {
  const read = await loadShoppingList();
  if (read === "pick") return <ScopeReloadNotice />;
  const { categories, allShoppingItems, scope } = read;

  return (
    <ShellScopeMatch scope={scope}>
      <div className="container space-y-6 py-6">
        <PageHeader
          title="Shopping List"
          subtitle="Items you've marked as Need on your Packing List. Check them off as you acquire them."
        />
        <ShoppingList
          categories={categories}
          items={allShoppingItems}
          actions={{ updateItemStatus: updateItemStatus.bind(null, scope), addCustomItem, deleteCustomItem }}
        />
      </div>
    </ShellScopeMatch>
  );
}
