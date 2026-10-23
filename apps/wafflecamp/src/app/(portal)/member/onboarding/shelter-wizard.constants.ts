import type { ShelterType } from "@/lib/contracts/shelters";

export const TENT_SHELTER_TYPES: { value: ShelterType; label: string }[] = [
  { value: "tent", label: "Tent" },
  { value: "shiftpod", label: "Shiftpod" },
  { value: "van", label: "Van" },
  { value: "car", label: "Car" },
  { value: "other", label: "Other" },
];

export const SHELTER_NAME_PLACEHOLDERS: Record<string, string> = {
  tent: "e.g., Dust Haven, The Shade Shack",
  shiftpod: "e.g., The Pod Squad, Shimmer Dome",
  van: "e.g., Vanadu, The Dust Cruiser",
  car: "e.g., Playa Chariot, The Dust Buggy",
  rv: "e.g., The Rolling Palace, Desert Yacht",
  trailer: "e.g., The Rolling Palace, Desert Yacht",
  other: "e.g., The Burner Bunker",
};
