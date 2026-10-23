export const filterPackableItemsBySearch = <T extends { name: string }>(items: T[], searchQuery: string): T[] => {
  const query = searchQuery.trim().toLowerCase();
  if (!query) return items;
  return items.filter((item) => item.name.toLowerCase().includes(query));
};

export const formatItemCount = (count: number): string => `${count} item${count !== 1 ? "s" : ""}`;

export const buildItemAssignmentKey = (isCustom: boolean, itemId: string): string => `${isCustom}-${itemId}`;

export const buildPackableItemListKey = (isCustom: boolean, itemId: string): string =>
  `${isCustom ? "custom" : "default"}-${itemId}`;
