import { describe, expect, it } from "vitest";

import { isStepThroughModel, titleCase } from "./format";

describe("titleCase", () => {
  it("title-cases snake_case bike types", () => {
    expect(titleCase("pedal_bike")).toBe("Pedal Bike");
    expect(titleCase("premium_2_seater")).toBe("Premium 2 Seater");
  });
});

describe("isStepThroughModel", () => {
  it("detects step-through frames regardless of spacing/casing/spelling", () => {
    expect(isStepThroughModel("Classic Playa Cruiser (Step-Through Frame)")).toBe(true);
    expect(isStepThroughModel("classic step through")).toBe(true);
    expect(isStepThroughModel("Step-Thru Playa Cruiser")).toBe(true);
  });

  it("returns false for standard frames", () => {
    expect(isStepThroughModel("Single Speed Cruiser")).toBe(false);
    expect(isStepThroughModel("M-70 Premium Playa Chopper")).toBe(false);
  });
});
