import type { JSX } from "react";

import { redirect } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { createClient } from "@/lib/supabase/server";

import { assignItemToBin, createBin, deleteBin, updateBin } from "./actions";
import {
  buildAssignedItemIdSets,
  buildBinItemCountMap,
  buildPackableIdSets,
  buildUnassignedPackableItems,
  countAssignedPackableItems,
  getUnassignedDefaultItemIds,
  mapBinsWithItemCounts,
} from "./pack-organizer.selectors";
import { PackOrganizerList } from "./pack-organizer-list";
import type { CustomItemRow } from "./types/custom-item-row";
import type { MemberPackingItemRow } from "./types/member-packing-item-row";
import type { PackBinRow } from "./types/pack-bin";
import type { PackBinItemRow } from "./types/pack-bin-item-row";
import type { PackingListItemRow } from "./types/packing-list-item-row";

export default async function PackOrganizerPage(): Promise<JSX.Element> {
  if (globalBackend() === "playaos") {
    const { domains } = await requirePlayaosMember();
    const { year, bins, items } = await domains.packingOrganizer.getList();
    return (
      <div className="container space-y-6 py-6">
        <PageHeader title="Pack Organizer" subtitle={`Organize your ${year} packing list into containers`} />
        <p className="text-base-content/60 text-sm">
          Your bins are available across all years. Item assignments are for {year}.
        </p>
        <PackOrganizerList
          bins={bins}
          unassignedItems={items.filter((item) => !item.containerId)}
          totalPackableItems={items.length}
          assignedCount={items.filter((item) => item.containerId).length}
          accountContainers
          actions={{ createBin, updateBin, deleteBin, assignItemToBin }}
        />
      </div>
    );
  }
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const year = new Date().getFullYear();

  const { data: binsData } = await supabase
    .from("pack_bins")
    .select("id, name, transport_type, sort_order, year")
    .eq("user_id", user.id)
    .eq("year", year)
    .order("sort_order");

  const bins = (binsData ?? []) as PackBinRow[];

  const binIds = bins.map((bin) => bin.id);
  let binItems: PackBinItemRow[] = [];
  if (binIds.length > 0) {
    const { data: binItemsData } = await supabase
      .from("pack_bin_items")
      .select("id, bin_id, item_id, custom_item_id")
      .in("bin_id", binIds);
    binItems = (binItemsData ?? []) as PackBinItemRow[];
  }

  const { assignedItemIds, assignedCustomItemIds } = buildAssignedItemIdSets(binItems);
  const itemCountMap = buildBinItemCountMap(binItems);
  const binsWithCounts = mapBinsWithItemCounts(bins, itemCountMap);

  const { data: memberItemsData } = await supabase
    .from("member_packing_items")
    .select("item_id, status")
    .eq("user_id", user.id)
    .eq("year", year);

  const memberItems = (memberItemsData ?? []) as MemberPackingItemRow[];

  const { data: customItemsData } = await supabase
    .from("member_custom_packing_items")
    .select("id, name, priority, status")
    .eq("user_id", user.id)
    .eq("year", year);

  const customItems = (customItemsData ?? []) as CustomItemRow[];

  const unassignedDefaultIds = getUnassignedDefaultItemIds(memberItems, assignedItemIds);

  let defaultItems: PackingListItemRow[] = [];
  if (unassignedDefaultIds.length > 0) {
    const { data: defaultItemsData } = await supabase
      .from("packing_list_items")
      .select("id, name, priority")
      .in("id", unassignedDefaultIds);
    defaultItems = (defaultItemsData ?? []) as PackingListItemRow[];
  }

  const unassignedItems = buildUnassignedPackableItems(defaultItems, customItems, assignedCustomItemIds);

  const { packableDefaultIds, packableCustomIds } = buildPackableIdSets(memberItems, customItems);
  const totalPackableItems = packableDefaultIds.size + packableCustomIds.size;
  const assignedCount = countAssignedPackableItems(binItems, packableDefaultIds, packableCustomIds);

  return (
    <div className="container space-y-6 py-6">
      <PageHeader title="Pack Organizer" subtitle="Organize your items into bins by transport method" />
      <PackOrganizerList
        bins={binsWithCounts}
        unassignedItems={unassignedItems}
        totalPackableItems={totalPackableItems}
        assignedCount={assignedCount}
        actions={{ createBin, updateBin, deleteBin, assignItemToBin }}
      />
    </div>
  );
}
