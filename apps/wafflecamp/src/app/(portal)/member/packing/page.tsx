import { redirect } from "next/navigation";

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import type { EventSelectionScope } from "@/lib/playaos/event-selection";
import { globalBackend } from "@/lib/playaos/flag";
import { loadInSelectedScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { createClient } from "@/lib/supabase/server";

import { addCustomItem, deleteCustomItem, updateItemStatus } from "./actions";
import { PackingList } from "./packing-list";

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

interface PackingRead {
  categories: Category[];
  allItems: Awaited<ReturnType<typeof loadLegacyPackingList>>["allItems"];
  /** The selection the list was read for; the status action binds it. `undefined` without one. */
  scope: EventSelectionScope | undefined;
}

async function loadPackingList(): Promise<PackingRead | "pick"> {
  if (globalBackend() === "playaos") {
    // PlayaOS v1 `/packing*` (ADR-103 D6 swap): the legacy tables are never read. The list is the
    // shell's selected event (#2509 review round 5); without a selection, the active year as before.
    const { domains } = await requirePlayaosMember();
    const loaded = await loadInSelectedScope(domains, (scope) => domains.memberPacking.getList(scope));
    if (loaded.kind === "pick") return "pick";
    return { categories: loaded.value.categories, allItems: loaded.value.items, scope: loaded.scope };
  }
  return { ...(await loadLegacyPackingList()), scope: undefined };
}

async function loadLegacyPackingList() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const year = new Date().getFullYear();

  // Get all categories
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
    .select("item_id, status, member_notes")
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

  // Transform items with their status
  const itemsWithStatus = items.map((item) => ({
    ...item,
    status: statusMap.get(item.id) || "review",
    isCustom: false,
  }));

  // Add custom items
  const customItemsWithFlag = customItems.map((item) => ({
    id: item.id,
    category_id: item.category_id,
    name: item.name,
    priority: item.priority,
    notes: item.notes,
    sort_order: 999,
    status: item.status,
    isCustom: true,
  }));

  const allItems = [...itemsWithStatus, ...customItemsWithFlag];
  return { categories, allItems };
}

export default async function MemberPackingPage() {
  const read = await loadPackingList();
  if (read === "pick") return <ScopeReloadNotice />;
  const { categories, allItems, scope } = read;

  // The whole page renders inside the shell-scope check (#2522 review): one wrapper, every view.
  return (
    <ShellScopeMatch scope={scope}>
      <div className="container space-y-6 py-6">
        <div>
          <h1 className="font-bold text-2xl">Packing List</h1>
          <p className="text-base-content/60">Track your Burning Man packing progress</p>
        </div>

        <PackingList
          canSetReview={globalBackend() !== "playaos"}
          categories={categories}
          items={allItems}
          actions={{ updateItemStatus: updateItemStatus.bind(null, scope), addCustomItem, deleteCustomItem }}
        />
      </div>
    </ShellScopeMatch>
  );
}
