"use client";

import {
  BatteryCharging,
  DoorOpen,
  Gift,
  HeartHandshake,
  Music,
  Package,
  Refrigerator,
  ShowerHead,
  Umbrella,
  Utensils,
} from "lucide-react";

/** Icon keys allowed in Storyblok for dues cover items. Must match docs. */
export const DUES_COVER_ICON_KEYS = [
  "battery_charging",
  "shower_head",
  "door_open",
  "utensils",
  "waffle",
  "music",
  "refrigerator",
  "umbrella",
  "gift",
  "package",
  "volunteer_activism",
] as const;

export type DuesCoverIconKey = (typeof DUES_COVER_ICON_KEYS)[number];

const iconClass = "h-5 w-5";

const DUES_COVER_ICONS: Record<DuesCoverIconKey, React.ReactNode> = {
  battery_charging: <BatteryCharging className={iconClass} />,
  shower_head: <ShowerHead className={iconClass} />,
  door_open: <DoorOpen className={iconClass} />,
  utensils: <Utensils className={iconClass} />,
  waffle: <span className="text-xl">🧇</span>,
  music: <Music className={iconClass} />,
  refrigerator: <Refrigerator className={iconClass} />,
  umbrella: <Umbrella className={iconClass} />,
  gift: <Gift className={iconClass} />,
  package: <Package className={iconClass} />,
  volunteer_activism: <HeartHandshake className={iconClass} />,
};

/** Resolve icon key from Storyblok to React node; falls back to first icon if invalid. */
export function getDuesCoverIcon(key: string | undefined, fallbackIndex: number): React.ReactNode {
  if (key && key in DUES_COVER_ICONS) {
    return DUES_COVER_ICONS[key as DuesCoverIconKey];
  }
  const safeIndex = fallbackIndex % DUES_COVER_ICON_KEYS.length;
  return DUES_COVER_ICONS[DUES_COVER_ICON_KEYS[safeIndex]];
}
