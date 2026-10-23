import { PACKABLE_STATUSES } from "./pack-organizer.constants";
import type { CustomItemRow } from "./types/custom-item-row";
import type { MemberPackingItemRow } from "./types/member-packing-item-row";
import type { PackBinItemRow } from "./types/pack-bin-item-row";
import type { PackableItem } from "./types/packable-item";
import type { PackingListItemRow } from "./types/packing-list-item-row";

export const isPackableStatus = (status: string): boolean =>
  PACKABLE_STATUSES.includes(status as (typeof PACKABLE_STATUSES)[number]);

export const buildAssignedItemIdSets = (
  binItems: PackBinItemRow[],
): { assignedItemIds: Set<string>; assignedCustomItemIds: Set<string> } => ({
  assignedItemIds: new Set(binItems.map((bi) => bi.item_id).filter((id): id is string => id !== null)),
  assignedCustomItemIds: new Set(binItems.map((bi) => bi.custom_item_id).filter((id): id is string => id !== null)),
});

export const buildBinItemCountMap = (binItems: PackBinItemRow[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const bi of binItems) {
    counts[bi.bin_id] = (counts[bi.bin_id] ?? 0) + 1;
  }
  return counts;
};

export const mapBinsWithItemCounts = <T extends { id: string }>(
  bins: T[],
  itemCountMap: Record<string, number>,
): Array<T & { itemCount: number }> =>
  bins.map((bin) => ({
    ...bin,
    itemCount: itemCountMap[bin.id] ?? 0,
  }));

export const buildPackableIdSets = (
  memberItems: MemberPackingItemRow[],
  customItems: Pick<CustomItemRow, "id" | "status">[],
): { packableDefaultIds: Set<string>; packableCustomIds: Set<string> } => ({
  packableDefaultIds: new Set(memberItems.filter((item) => isPackableStatus(item.status)).map((item) => item.item_id)),
  packableCustomIds: new Set(customItems.filter((item) => isPackableStatus(item.status)).map((item) => item.id)),
});

export const getUnassignedDefaultItemIds = (
  memberItems: MemberPackingItemRow[],
  assignedItemIds: Set<string>,
): string[] =>
  memberItems
    .filter((item) => isPackableStatus(item.status) && !assignedItemIds.has(item.item_id))
    .map((item) => item.item_id);

export const mapDefaultRowsToPackableItems = (items: PackingListItemRow[]): PackableItem[] =>
  items.map((item) => ({
    id: item.id,
    name: item.name,
    priority: item.priority,
    isCustom: false,
  }));

export const mapUnassignedCustomItems = (
  customItems: CustomItemRow[],
  assignedCustomItemIds: Set<string>,
): PackableItem[] =>
  customItems
    .filter((item) => isPackableStatus(item.status) && !assignedCustomItemIds.has(item.id))
    .map((item) => ({
      id: item.id,
      name: item.name,
      priority: item.priority,
      isCustom: true,
    }));

export const buildUnassignedPackableItems = (
  defaultItems: PackingListItemRow[],
  customItems: CustomItemRow[],
  assignedCustomItemIds: Set<string>,
): PackableItem[] => [
  ...mapDefaultRowsToPackableItems(defaultItems),
  ...mapUnassignedCustomItems(customItems, assignedCustomItemIds),
];

export const countAssignedPackableItems = (
  binItems: PackBinItemRow[],
  packableDefaultIds: Set<string>,
  packableCustomIds: Set<string>,
): number =>
  binItems.filter((bi) => {
    if (bi.item_id) return packableDefaultIds.has(bi.item_id);
    if (bi.custom_item_id) return packableCustomIds.has(bi.custom_item_id);
    return false;
  }).length;

export const computeAssignmentProgress = (
  assignedCount: number,
  totalPackableItems: number,
): { assignedCount: number; totalPackableItems: number; progressPercent: number } => ({
  assignedCount,
  totalPackableItems,
  progressPercent: totalPackableItems > 0 ? Math.round((assignedCount / totalPackableItems) * 100) : 100,
});

export const resolveAssignedItemsForBin = (
  binItemsForBin: PackBinItemRow[],
  packingListItems: PackingListItemRow[],
  customItems: Pick<CustomItemRow, "id" | "name" | "priority">[],
): PackableItem[] =>
  binItemsForBin.map((bi) => {
    if (bi.item_id) {
      const item = packingListItems.find((row) => row.id === bi.item_id);
      return {
        id: bi.item_id,
        name: item?.name ?? "Unknown",
        priority: item?.priority ?? null,
        isCustom: false,
      };
    }

    const item = customItems.find((row) => row.id === bi.custom_item_id);
    return {
      id: bi.custom_item_id as string,
      name: item?.name ?? "Unknown",
      priority: item?.priority ?? null,
      isCustom: true,
    };
  });
