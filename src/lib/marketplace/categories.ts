/**
 * Human labels for the marketplace listing categories (the DB-side enum lives in
 * @playa-os/db; these are the presentation labels for the public UI).
 */
export const MARKETPLACE_CATEGORIES = [
  { value: "for_sale", label: "For Sale" },
  { value: "free", label: "Free" },
  { value: "wanted", label: "Wanted" },
  { value: "services", label: "Services" },
  { value: "gigs", label: "Gigs" },
  { value: "housing", label: "Housing" },
  { value: "lost_found", label: "Lost & Found" },
  { value: "rides", label: "Rides" },
  { value: "community", label: "Community" },
  { value: "missed_connections", label: "Missed Connections" },
] as const;

export type MarketplaceCategory = (typeof MARKETPLACE_CATEGORIES)[number]["value"];

export const CATEGORY_LABELS = Object.fromEntries(MARKETPLACE_CATEGORIES.map((c) => [c.value, c.label])) as Record<
  MarketplaceCategory,
  string
>;

export function isMarketplaceCategory(value: string | undefined): value is MarketplaceCategory {
  return value != null && Object.hasOwn(CATEGORY_LABELS, value);
}

export function categoryLabel(value: string): string {
  return isMarketplaceCategory(value) ? CATEGORY_LABELS[value] : value;
}
