import type { JSX } from "react";

import { notFound, redirect } from "next/navigation";

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { PageHeader } from "@/components/page-header";
import { hrefInScope } from "@/lib/playaos/event-selection";
import { globalBackend } from "@/lib/playaos/flag";
import { loadInSelectedScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { createClient } from "@/lib/supabase/server";

import { assignItemToBin, deleteBin, removeItemFromBin, updateBin } from "../actions";
import {
  buildAssignedItemIdSets,
  buildUnassignedPackableItems,
  getUnassignedDefaultItemIds,
  resolveAssignedItemsForBin,
} from "../pack-organizer.selectors";
import type { CustomItemRow } from "../types/custom-item-row";
import type { MemberPackingItemRow } from "../types/member-packing-item-row";
import type { PackBinRow } from "../types/pack-bin";
import type { PackBinItemRow } from "../types/pack-bin-item-row";
import type { PackingListItemRow } from "../types/packing-list-item-row";
import { BinDetail } from "./bin-detail";

interface BinDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function BinDetailPage({ params }: BinDetailPageProps): Promise<JSX.Element> {
  const { id: binId } = await params;
  if (globalBackend() === "playaos") {
    const { domains } = await requirePlayaosMember();
    // As the organizer list: the selected event's year, and every write bound to it (playa-0i3qp.11.140).
    const loaded = await loadInSelectedScope(domains, (scope) => domains.packingOrganizer.getList(scope));
    if (loaded.kind === "pick") return <ScopeReloadNotice />;
    const { bins, items, year } = loaded.value;
    const bin = bins.find((entry) => entry.id === binId);
    if (!bin) notFound();
    return (
      <ShellScopeMatch scope={loaded.scope}>
        <div className="container space-y-6 py-6">
          <PageHeader
            title={bin.name}
            subtitle={`Pack Organizer · ${year}`}
            actions={
              <a href={hrefInScope("/member/pack-organizer", loaded.scope)} className="btn btn-ghost btn-sm">
                &larr; Back
              </a>
            }
          />
          <BinDetail
            bin={bin}
            assignedItems={items.filter((item) => item.containerId === binId)}
            unassignedItems={items.filter((item) => !item.containerId)}
            accountContainers
            actions={{
              updateBin: updateBin.bind(null, year),
              deleteBin: deleteBin.bind(null, year),
              assignItemToBin: assignItemToBin.bind(null, year),
              removeItemFromBin: removeItemFromBin.bind(null, year),
            }}
          />
        </div>
      </ShellScopeMatch>
    );
  }
  return legacyBinDetailPage(binId);
}

/** The legacy backend's bin: the calendar year, read from Supabase, with no event scope. */
async function legacyBinDetailPage(binId: string): Promise<JSX.Element> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const year = new Date().getFullYear();

  const { data: binData } = await supabase
    .from("pack_bins")
    .select("id, name, transport_type")
    .eq("id", binId)
    .eq("user_id", user.id)
    .eq("year", year)
    .single();

  if (!binData) notFound();

  const bin = binData as PackBinRow;

  const { data: binItemsData } = await supabase
    .from("pack_bin_items")
    .select("id, item_id, custom_item_id, bin_id")
    .eq("bin_id", binId)
    .eq("year", year);

  const binItems = (binItemsData ?? []) as PackBinItemRow[];

  const defaultItemIds = binItems.filter((bi) => bi.item_id !== null).map((bi) => bi.item_id as string);
  const customItemIds = binItems.filter((bi) => bi.custom_item_id !== null).map((bi) => bi.custom_item_id as string);

  let defaultItems: PackingListItemRow[] = [];
  if (defaultItemIds.length > 0) {
    const { data } = await supabase.from("packing_list_items").select("id, name, priority").in("id", defaultItemIds);
    defaultItems = (data ?? []) as PackingListItemRow[];
  }

  let assignedCustomItems: Pick<CustomItemRow, "id" | "name" | "priority">[] = [];
  if (customItemIds.length > 0) {
    const { data } = await supabase
      .from("member_custom_packing_items")
      .select("id, name, priority")
      .in("id", customItemIds);
    assignedCustomItems = (data ?? []) as Pick<CustomItemRow, "id" | "name" | "priority">[];
  }

  const assignedItems = resolveAssignedItemsForBin(binItems, defaultItems, assignedCustomItems);

  const { data: memberItemsData } = await supabase
    .from("member_packing_items")
    .select("item_id, status")
    .eq("user_id", user.id)
    .eq("year", year);

  const memberItems = (memberItemsData ?? []) as MemberPackingItemRow[];

  const { data: allCustomItemsData } = await supabase
    .from("member_custom_packing_items")
    .select("id, name, priority, status")
    .eq("user_id", user.id)
    .eq("year", year);

  const allCustomItems = (allCustomItemsData ?? []) as CustomItemRow[];

  const { data: allBinItemsData } = await supabase
    .from("pack_bin_items")
    .select("item_id, custom_item_id, bin_id")
    .eq("year", year);

  const allBinItems = (allBinItemsData ?? []) as PackBinItemRow[];
  const { assignedItemIds, assignedCustomItemIds } = buildAssignedItemIdSets(allBinItems);

  const unassignedDefaultIds = getUnassignedDefaultItemIds(memberItems, assignedItemIds);

  let unassignedDefaultItems: PackingListItemRow[] = [];
  if (unassignedDefaultIds.length > 0) {
    const { data } = await supabase
      .from("packing_list_items")
      .select("id, name, priority")
      .in("id", unassignedDefaultIds);
    unassignedDefaultItems = (data ?? []) as PackingListItemRow[];
  }

  const unassignedItems = buildUnassignedPackableItems(unassignedDefaultItems, allCustomItems, assignedCustomItemIds);

  return (
    <div className="container space-y-6 py-6">
      <PageHeader
        title={bin.name}
        subtitle="Pack Organizer"
        actions={
          <a href="/member/pack-organizer" className="btn btn-ghost btn-sm">
            &larr; Back
          </a>
        }
      />
      <BinDetail
        bin={bin}
        assignedItems={assignedItems}
        unassignedItems={unassignedItems}
        actions={{
          updateBin: updateBin.bind(null, undefined),
          deleteBin: deleteBin.bind(null, undefined),
          assignItemToBin: assignItemToBin.bind(null, undefined),
          removeItemFromBin: removeItemFromBin.bind(null, undefined),
        }}
      />
    </div>
  );
}
