import { ORG_FEATURES, type OrgFeature } from "@playa-os/casl/abilities";
import { describe, expect, it } from "vitest";

import { type EffectiveEventFeatures, eventFeatureForPath, isPathEnabledForEvent } from "./event-feature-routes";

function allEnabledExcept(...disabled: OrgFeature[]): EffectiveEventFeatures {
  return Object.fromEntries(ORG_FEATURES.map((feature) => [feature, !disabled.includes(feature)])) as Record<
    OrgFeature,
    boolean
  >;
}

describe("eventFeatureForPath", () => {
  it.each([
    ["/admin/kitchen", "KitchenManagement"],
    ["/admin/kitchen/menu/123", "KitchenManagement"],
    ["/member/packing", "Packing"],
    ["/member/playa", "PlayaResources"],
    ["/admin/documents/waiver-builder", "DocumentManagement"],
    ["/admin/tickets", "ShelterManagement"],
    ["/admin/sap", "ShelterManagement"],
    ["/admin/logistics/unsure-dates", "ShelterManagement"],
    ["/member/pay-rv-fees", "ShelterManagement"],
    ["/admin/bikes", "BikeRentals"],
    ["/member/bikes", "BikeRentals"],
  ] as const)("maps %s to %s", (path, feature) => {
    expect(eventFeatureForPath(path)).toBe(feature);
  });

  it.each([
    "/admin/meetings",
    "/member/meetings",
    "/admin/dashboard",
    "/admin/kitchenette",
    "/admin/content",
    // Stored VehicleRegistration flags are false on camps that use this page.
    "/admin/vehicle-passes",
  ])("leaves %s ungated", (path) => {
    expect(eventFeatureForPath(path)).toBeNull();
  });
});

describe("isPathEnabledForEvent", () => {
  it("hides a gated path when its feature is off and keeps ungated paths", () => {
    const features = allEnabledExcept("Packing");
    expect(isPathEnabledForEvent(features, "/member/packing")).toBe(false);
    expect(isPathEnabledForEvent(features, "/member/shifts")).toBe(true);
    expect(isPathEnabledForEvent(features, "/member/meetings")).toBe(true);
  });
});
