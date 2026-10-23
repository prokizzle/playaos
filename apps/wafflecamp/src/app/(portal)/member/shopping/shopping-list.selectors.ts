import { PRIORITY_SORT } from "./shopping-list.constants";
import { isItemAcquired } from "./shopping-list.utils";
import type { ShoppingListItem } from "./types/shopping-list-item";

export interface ShoppingStats {
  totalCount: number;
  acquiredCount: number;
  mustCount: number;
  niceCount: number;
  optionalCount: number;
}

export function sortShoppingItems(
  items: ShoppingListItem[],
  checkedItems: Set<string>,
  uncheckedItems: Set<string>,
): ShoppingListItem[] {
  return [...items].sort((left, right) => {
    const leftIsAcquired = isItemAcquired(left, checkedItems, uncheckedItems);
    const rightIsAcquired = isItemAcquired(right, checkedItems, uncheckedItems);

    if (leftIsAcquired !== rightIsAcquired) {
      return leftIsAcquired ? 1 : -1;
    }

    const leftPriority = PRIORITY_SORT[left.priority ?? ""] ?? 1;
    const rightPriority = PRIORITY_SORT[right.priority ?? ""] ?? 1;
    if (leftPriority !== rightPriority) {
      return rightPriority - leftPriority;
    }

    return left.sort_order - right.sort_order;
  });
}

export function computeShoppingStats(
  items: ShoppingListItem[],
  checkedItems: Set<string>,
  uncheckedItems: Set<string>,
): ShoppingStats {
  return {
    totalCount: items.length,
    acquiredCount: items.filter((item) => isItemAcquired(item, checkedItems, uncheckedItems)).length,
    mustCount: items.filter((item) => item.priority === "must").length,
    niceCount: items.filter((item) => item.priority === "nice").length,
    optionalCount: items.filter((item) => item.priority === "optional").length,
  };
}

export function computeShoppingProgress(acquiredCount: number, totalCount: number): number {
  if (totalCount === 0) {
    return 100;
  }

  return Math.round((acquiredCount / totalCount) * 100);
}
