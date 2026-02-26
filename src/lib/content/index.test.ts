import { describe, expect, it } from "vitest";

import { DUES_INFO, DUES_TIERS, getStepsByTier, ONBOARDING_STEPS } from "./index";

describe("content barrel export", () => {
  it("re-exports camp-info content", () => {
    expect(DUES_INFO).toBeDefined();
    expect(DUES_TIERS).toBeDefined();
  });

  it("re-exports onboarding-steps content", () => {
    expect(ONBOARDING_STEPS).toBeDefined();
    expect(typeof getStepsByTier).toBe("function");
  });
});
