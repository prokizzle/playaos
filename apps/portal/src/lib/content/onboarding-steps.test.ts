import { describe, expect, it } from "vitest";

import {
  getCriticalSteps,
  getOptionalSteps,
  getRecommendedSteps,
  getStepsByTier,
  getTierInfo,
  getTrackableSteps,
  ONBOARDING_STEPS,
} from "./onboarding-steps";

describe("ONBOARDING_STEPS", () => {
  it("exports a non-empty array of steps", () => {
    expect(ONBOARDING_STEPS.length).toBeGreaterThan(0);
  });

  it("each step has required fields", () => {
    for (const step of ONBOARDING_STEPS) {
      expect(step.id).toBeTruthy();
      expect(step.title).toBeTruthy();
      expect(step.description).toBeTruthy();
      expect(["critical", "recommended", "optional"]).toContain(step.tier);
      expect(typeof step.trackable).toBe("boolean");
      expect(step.icon).toBeTruthy();
    }
  });
});

describe("getStepsByTier", () => {
  it("returns only critical steps", () => {
    const steps = getStepsByTier("critical");
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.every((s) => s.tier === "critical")).toBe(true);
  });

  it("returns only optional steps", () => {
    const steps = getStepsByTier("optional");
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.every((s) => s.tier === "optional")).toBe(true);
  });

  it("returns empty array for tier with no steps", () => {
    const steps = getStepsByTier("recommended");
    expect(steps).toEqual([]);
  });
});

describe("getCriticalSteps", () => {
  it("returns critical steps", () => {
    const steps = getCriticalSteps();
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.every((s) => s.tier === "critical")).toBe(true);
  });
});

describe("getRecommendedSteps", () => {
  it("returns recommended steps (currently none)", () => {
    const steps = getRecommendedSteps();
    expect(steps).toEqual([]);
  });
});

describe("getOptionalSteps", () => {
  it("returns optional steps", () => {
    const steps = getOptionalSteps();
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.every((s) => s.tier === "optional")).toBe(true);
  });
});

describe("getTrackableSteps", () => {
  it("returns only trackable steps", () => {
    const steps = getTrackableSteps();
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.every((s) => s.trackable)).toBe(true);
  });

  it("excludes non-trackable steps", () => {
    const steps = getTrackableSteps();
    const nonTrackable = ONBOARDING_STEPS.filter((s) => !s.trackable);
    for (const nt of nonTrackable) {
      expect(steps.find((s) => s.id === nt.id)).toBeUndefined();
    }
  });
});

describe("getTierInfo", () => {
  it("returns correct info for critical tier", () => {
    expect(getTierInfo("critical")).toEqual({
      label: "Required",
      badgeClass: "badge-error",
      priority: 1,
    });
  });

  it("returns correct info for recommended tier", () => {
    expect(getTierInfo("recommended")).toEqual({
      label: "Recommended",
      badgeClass: "badge-warning",
      priority: 2,
    });
  });

  it("returns correct info for optional tier", () => {
    expect(getTierInfo("optional")).toEqual({
      label: "Optional",
      badgeClass: "badge-ghost",
      priority: 3,
    });
  });
});
