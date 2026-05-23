export const CATEGORIES = [
  "infrastructure",
  "kitchen",
  "power",
  "water",
  "swag",
  "tools",
  "safety",
  "decor",
  "other",
] as const;

export type Category = (typeof CATEGORIES)[number];

export interface InventoryLocationRow {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
}

export const categoryLabels: Record<Category, string> = {
  infrastructure: "Infrastructure",
  kitchen: "Kitchen",
  power: "Power",
  water: "Water",
  swag: "Swag/Merch",
  tools: "Tools",
  safety: "Safety",
  decor: "Decor",
  other: "Other",
};

export function requireCategory(value: unknown): Category {
  if (!CATEGORIES.includes(value as Category)) {
    throw new Error(`Invalid category: ${String(value)}. Must be one of: ${CATEGORIES.join(", ")}`);
  }
  return value as Category;
}

export interface InventoryItem {
  id: string;
  name: string | null;
  description: string | null;
  category: Category;
  locationId: string;
  locationName: string;
  quantityOnHand: number;
  quantityNeeded: number | null;
  unitCost: string | null;
  purchaseUrl: string | null;
  notes: string | null;
}
