/**
 * Per-org "What Your Dues Cover" perks. Stored in org_content under
 * DUES_PERKS_CONTENT_KEY as valueRich (DuesPerk[]). `icon` is a Lucide icon
 * name from the curated, closed set below — the renderer maps it to a
 * statically-imported component (no dynamic lucide-react indexing).
 */
export interface DuesPerk {
  label: string;
  icon: string;
}

export const DUES_PERKS_CONTENT_KEY = "dues_perks";

export const DUES_PERK_ICON_NAMES = [
  "BatteryCharging",
  "ShowerHead",
  "DoorOpen",
  "Utensils",
  "Music",
  "Refrigerator",
  "Umbrella",
  "Gift",
  "Package",
  "Truck",
  "Wifi",
  "Coffee",
  "Tent",
  "Flame",
  "Droplet",
  "Sun",
  "Zap",
  "Heart",
  "Star",
  "Sparkles",
  "Tag",
  "Wrench",
  "Bus",
  "CircleCheck",
] as const;

export type DuesPerkIconName = (typeof DUES_PERK_ICON_NAMES)[number];

// Re-export the dues-page section-visibility contract so existing imports from
// `.../contracts/dues-perks` keep resolving after the sections concern moved to
// its own single-responsibility module.
export * from "./dues-sections";
