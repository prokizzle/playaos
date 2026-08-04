import type { ShiftRoleOption } from "./types";

export const SHIFT_ROLES: ShiftRoleOption[] = [
  { value: "volunteer", label: "Volunteer", group: "Service" },
  { value: "lead", label: "Lead", group: "Service" },
  { value: "grill_master", label: "Grill Master", group: "Service" },
  { value: "batter_maker", label: "Batter Maker", group: "Service" },
  { value: "fluffer", label: "Fluffer", group: "Service" },
  { value: "water", label: "Water", group: "Camp" },
  { value: "pump_trucks", label: "Pump Trucks", group: "Camp" },
  { value: "placement", label: "Placement", group: "Camp" },
  { value: "power_hookup", label: "Power Hookup", group: "Camp" },
  { value: "burn_barrel", label: "Burn Barrel", group: "Camp" },
  { value: "compost_recycling", label: "Compost/Recycling", group: "Camp" },
];

export const DEFAULT_ROLE_LABELS = SHIFT_ROLES;
