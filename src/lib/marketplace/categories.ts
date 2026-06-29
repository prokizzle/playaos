import type { ListingCategory, ListingFlagReason } from "@playa-os/db";

/**
 * Human labels for the marketplace listing categories. `satisfies` ties the
 * value list to the DB-side `ListingCategory` enum (@playa-os/db) so the two
 * can't drift — a DB category missing here is a compile error. These are the
 * presentation labels for the public UI.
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
] as const satisfies readonly { value: ListingCategory; label: string }[];

export type MarketplaceCategory = (typeof MARKETPLACE_CATEGORIES)[number]["value"];

// Compile-time exhaustiveness: `satisfies` above rejects an invalid value, but
// not a MISSING one. If a category is added to ListingCategory in @playa-os/db
// without an entry above, `Exclude<…>` becomes non-never and fails the
// `extends never` constraint here — a build error, not silent drift.
type AssertNever<T extends never> = T;
type _ExhaustiveCategories = AssertNever<Exclude<ListingCategory, MarketplaceCategory>>;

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

/** Moderation flag reasons (UI labels). `satisfies` ties values to the DB enum. */
export const FLAG_REASONS = [
  { value: "spam", label: "Spam" },
  { value: "prohibited", label: "Prohibited or unsafe" },
  { value: "other", label: "Other" },
] as const satisfies readonly { value: ListingFlagReason; label: string }[];
