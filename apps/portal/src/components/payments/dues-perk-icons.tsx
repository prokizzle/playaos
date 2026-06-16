import { DUES_PERK_ICON_NAMES, type DuesPerkIconName } from "@playa-os/portal-data/contracts/dues-perks";
import {
  BatteryCharging,
  Bus,
  CircleCheck,
  Coffee,
  DoorOpen,
  Droplet,
  Flame,
  Gift,
  Heart,
  type LucideIcon,
  Music,
  Package,
  Refrigerator,
  ShowerHead,
  Sparkles,
  Star,
  Sun,
  Tag,
  Tent,
  Truck,
  Umbrella,
  Utensils,
  Wifi,
  Wrench,
  Zap,
} from "lucide-react";

/** Closed name->component map. Keys MUST match DUES_PERK_ICON_NAMES exactly. */
export const DUES_PERK_ICON_COMPONENTS: Record<DuesPerkIconName, LucideIcon> = {
  BatteryCharging,
  ShowerHead,
  DoorOpen,
  Utensils,
  Music,
  Refrigerator,
  Umbrella,
  Gift,
  Package,
  Truck,
  Wifi,
  Coffee,
  Tent,
  Flame,
  Droplet,
  Sun,
  Zap,
  Heart,
  Star,
  Sparkles,
  Tag,
  Wrench,
  Bus,
  CircleCheck,
};

function isKnownIcon(name: string): name is DuesPerkIconName {
  return (DUES_PERK_ICON_NAMES as readonly string[]).includes(name);
}

/** Render a perk icon by name; unknown/legacy names fall back to CircleCheck. */
export function DuesPerkIcon({ name, className = "h-5 w-5" }: { name: string; className?: string }) {
  const Icon = isKnownIcon(name) ? DUES_PERK_ICON_COMPONENTS[name] : CircleCheck;
  return <Icon className={className} aria-hidden="true" />;
}
