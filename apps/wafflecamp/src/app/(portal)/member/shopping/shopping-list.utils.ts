import { TRUNCATE_AT } from "./shopping-list.constants";
import type { ShoppingListItem } from "./types/shopping-list-item";

export function getIsLongNote(notes: string | null): boolean {
  return notes !== null && notes.length > TRUNCATE_AT;
}

export function isItemAcquired(
  item: ShoppingListItem,
  checkedItems: Set<string>,
  uncheckedItems: Set<string>,
): boolean {
  return (item.status === "have" && !uncheckedItems.has(item.id)) || checkedItems.has(item.id);
}
