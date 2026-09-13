import { describe, expect, it } from "vitest";

import { bikeImageSrc } from "./bike-image";

describe("bikeImageSrc", () => {
  it("maps premium types to their photo", () => {
    expect(bikeImageSrc("premium_2_seater", "M-66X Premium 2 Seater")).toBe("/bikes/premium-2-seater.webp");
    expect(bikeImageSrc("premium_chopper", "M-70 Premium Playa Chopper")).toBe("/bikes/premium-chopper.webp");
    expect(bikeImageSrc("e_trike", "Ultimate Playa E-Trike")).toBe("/bikes/e-trike.webp");
    expect(bikeImageSrc("folding_electric", "Folding Electric")).toBe("/bikes/folding-electric.webp");
  });

  it("splits ebike + pedal by frame", () => {
    expect(bikeImageSrc("ebike", "Classic Playa Cruiser")).toBe("/bikes/ebike-standard.webp");
    expect(bikeImageSrc("ebike", "Classic Playa Cruiser (Step-Through Frame)")).toBe("/bikes/ebike-step-through.jpg");
    expect(bikeImageSrc("pedal_bike", "Single Speed Cruiser-Standard")).toBe("/bikes/pedal-standard.webp");
    expect(bikeImageSrc("pedal_bike", "Step-Thru Playa Cruiser")).toBe("/bikes/pedal-step-through.webp");
  });

  it("returns null for an unknown type", () => {
    expect(bikeImageSrc("hoverboard", "Mystery")).toBeNull();
  });
});
