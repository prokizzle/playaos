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

export const LOCATIONS = [
  "container_b1",
  "container_b2",
  "container_b3",
  "chilly",
  "storage_unit",
  "personal",
  "onsite",
  "offsite",
  "unknown",
] as const;

export type Category = (typeof CATEGORIES)[number];
export type Location = (typeof LOCATIONS)[number];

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

export const locationLabels: Record<Location, string> = {
  container_b1: "Container B1",
  container_b2: "Container B2",
  container_b3: "Container B3",
  chilly: "Chilly (Kitchen)",
  storage_unit: "Storage Unit",
  personal: "Personal/Member",
  onsite: "On-site",
  offsite: "Off-site",
  unknown: "Unknown",
};

export function requireCategory(value: unknown): Category {
  if (!CATEGORIES.includes(value as Category)) {
    throw new Error(`Invalid category: ${String(value)}. Must be one of: ${CATEGORIES.join(", ")}`);
  }
  return value as Category;
}

export function requireLocation(value: unknown): Location {
  if (!LOCATIONS.includes(value as Location)) {
    throw new Error(`Invalid location: ${String(value)}. Must be one of: ${LOCATIONS.join(", ")}`);
  }
  return value as Location;
}

export interface InventoryItem {
  id: string;
  name: string | null;
  description: string | null;
  category: string;
  location: string;
  quantity_on_hand: number;
  quantity_needed: number | null;
  unit_cost: number | null;
  purchase_url: string | null;
  notes: string | null;
}
