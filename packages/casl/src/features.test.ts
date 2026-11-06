import { describe, expect, it } from "vitest";

import { isEventFeatureEnabled } from "./features";

describe("isEventFeatureEnabled", () => {
  it("preserves legacy allow defaults when an organization has no preset", () => {
    expect(isEventFeatureEnabled({ orgFeatures: {}, eventOverrides: {}, feature: "ShelterManagement" })).toBe(true);
    expect(isEventFeatureEnabled({ orgFeatures: {}, eventPreset: "theme_camp", feature: "ShelterManagement" })).toBe(
      true,
    );
  });

  it("uses nonprofit organization preset defaults rather than legacy allow for absent flags", () => {
    expect(isEventFeatureEnabled({ orgFeatures: {}, orgPreset: "membership", feature: "ShelterManagement" })).toBe(
      false,
    );
    expect(isEventFeatureEnabled({ orgFeatures: {}, orgPreset: "membership", feature: "DuesPayments" })).toBe(true);
  });

  it("applies stored organization overrides after preset defaults", () => {
    expect(
      isEventFeatureEnabled({
        orgFeatures: { ShelterManagement: true },
        orgPreset: "membership",
        feature: "ShelterManagement",
      }),
    ).toBe(true);
    expect(
      isEventFeatureEnabled({
        orgFeatures: { ShelterManagement: true },
        orgPreset: "membership",
        eventPreset: null,
        feature: "ShelterManagement",
      }),
    ).toBe(true);
  });

  it("uses a legacy organization's explicit allow policy when an event has its own preset", () => {
    expect(isEventFeatureEnabled({ orgFeatures: {}, eventPreset: "membership", feature: "DuesPayments" })).toBe(true);
  });

  it("fails closed for unknown persisted presets", () => {
    expect(isEventFeatureEnabled({ orgFeatures: {}, eventPreset: "unknown", feature: "DuesPayments" })).toBe(false);
  });

  it("allows different event presets within one organization", () => {
    const org = { orgFeatures: {}, orgPreset: "theme_camp" };
    expect(isEventFeatureEnabled({ ...org, eventPreset: "theme_camp", feature: "KitchenManagement" })).toBe(true);
    expect(isEventFeatureEnabled({ ...org, eventPreset: "membership", feature: "KitchenManagement" })).toBe(false);
  });

  it("lets event overrides disable capabilities but never bypass an org disable", () => {
    expect(
      isEventFeatureEnabled({
        orgFeatures: { ShelterManagement: false },
        orgPreset: "theme_camp",
        eventPreset: "theme_camp",
        eventOverrides: { ShelterManagement: true },
        feature: "ShelterManagement",
      }),
    ).toBe(false);
    expect(
      isEventFeatureEnabled({
        orgFeatures: {},
        orgPreset: "theme_camp",
        eventOverrides: { ShelterManagement: false },
        feature: "ShelterManagement",
      }),
    ).toBe(false);
  });
  it("applies nonprofit organization defaults and event overrides", () => {
    const org = { orgFeatures: {}, orgPreset: "nonprofit" };
    expect(isEventFeatureEnabled({ ...org, feature: "ApplicationWorkflow" })).toBe(true);
    expect(isEventFeatureEnabled({ ...org, feature: "KitchenManagement" })).toBe(false);
    expect(
      isEventFeatureEnabled({ ...org, eventOverrides: { ShiftScheduling: false }, feature: "ShiftScheduling" }),
    ).toBe(false);
    expect(
      isEventFeatureEnabled({ ...org, eventOverrides: { ShelterManagement: true }, feature: "ShelterManagement" }),
    ).toBe(false);
  });

  it("lets a nonprofit organization's explicit enable reach an event override", () => {
    expect(
      isEventFeatureEnabled({
        orgFeatures: { ShelterManagement: true },
        orgPreset: "nonprofit",
        eventPreset: "nonprofit",
        eventOverrides: { ShelterManagement: true },
        feature: "ShelterManagement",
      }),
    ).toBe(true);
  });
});
