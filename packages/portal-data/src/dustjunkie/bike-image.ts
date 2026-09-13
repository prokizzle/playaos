import { isStepThroughModel } from "./format";

/**
 * Self-hosted bike photos for the catalog, mirroring DustJunkie's own showcase.
 * DustJunkie has no per-bike image field — photos are keyed by bike_type (and,
 * for ebike/pedal, by frame). Returns a path under the consuming app's
 * `/public/bikes` (the files themselves stay with that app), or null for an
 * unknown type so the UI can fall back to a placeholder.
 */
const IMAGE_BY_TYPE: Readonly<Record<string, string>> = {
  premium_2_seater: "/bikes/premium-2-seater.webp",
  premium_chopper: "/bikes/premium-chopper.webp",
  e_trike: "/bikes/e-trike.webp",
  folding_electric: "/bikes/folding-electric.webp",
};

export const bikeImageSrc = (bikeType: string, model: string): string | null => {
  if (bikeType === "ebike") {
    return isStepThroughModel(model) ? "/bikes/ebike-step-through.jpg" : "/bikes/ebike-standard.webp";
  }
  if (bikeType === "pedal_bike") {
    return isStepThroughModel(model) ? "/bikes/pedal-step-through.webp" : "/bikes/pedal-standard.webp";
  }
  return IMAGE_BY_TYPE[bikeType] ?? null;
};
