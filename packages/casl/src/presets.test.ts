import { describe, expect, it } from "vitest";

import { ORG_FEATURES, type OrgFeature } from "./abilities";
import { buildPresetFeatureMap, buildPresetFeatures, ORG_PRESETS, type OrgPreset } from "./presets";

/** Build a complete feature map with exactly the listed features enabled. */
function enabledOnly(...enabled: OrgFeature[]): Record<OrgFeature, boolean> {
  return Object.fromEntries(ORG_FEATURES.map((feature) => [feature, enabled.includes(feature)])) as Record<
    OrgFeature,
    boolean
  >;
}

const CORE: OrgFeature[] = ["ShiftScheduling", "DuesPayments", "DocumentManagement", "ContentEditor"];
/** Every preset except nonprofit keeps the playa-specific member resources on. */
const BASE: OrgFeature[] = [...CORE, "Packing", "PlayaResources"];

const EXPECTED_PRESET_FEATURES: Record<OrgPreset, Record<OrgFeature, boolean>> = {
  theme_camp: enabledOnly(
    ...BASE,
    "ApplicationWorkflow",
    "ShelterManagement",
    "KitchenManagement",
    "BudgetManagement",
    "SummerCamp",
    "InventoryManagement",
    "TasksManagement",
    "VendorManagement",
    "CampCheckin",
    "AdminTeams",
  ),
  art_car: enabledOnly(...BASE, "VehicleRegistration", "CrewManagement"),
  mutant_vehicle: enabledOnly(...BASE, "VehicleRegistration", "CrewManagement"),
  festival_camp: enabledOnly(
    ...BASE,
    "ApplicationWorkflow",
    "ShelterManagement",
    "BudgetManagement",
    "TasksManagement",
    "VendorManagement",
    "AdminTeams",
  ),
  regional_camp: enabledOnly(
    ...BASE,
    "ApplicationWorkflow",
    "ShelterManagement",
    "KitchenManagement",
    "BudgetManagement",
    "InventoryManagement",
    "TasksManagement",
    "VendorManagement",
    "CampCheckin",
    "AdminTeams",
  ),
  membership: enabledOnly(...BASE),
  nonprofit: enabledOnly(
    ...CORE,
    "ApplicationWorkflow",
    "BudgetManagement",
    "TasksManagement",
    "VendorManagement",
    "AdminTeams",
  ),
  operations: enabledOnly(
    ...BASE,
    "BudgetManagement",
    "InventoryManagement",
    "TasksManagement",
    "VendorManagement",
    "AdminTeams",
  ),
  lite: enabledOnly(...BASE),
  other: enabledOnly(
    ...BASE,
    "ApplicationWorkflow",
    "ShelterManagement",
    "BudgetManagement",
    "TasksManagement",
    "VendorManagement",
    "AdminTeams",
  ),
};

describe("buildPresetFeatureMap", () => {
  it("covers every preset in ORG_PRESETS", () => {
    expect(Object.keys(EXPECTED_PRESET_FEATURES).sort()).toEqual([...ORG_PRESETS].sort());
  });

  it.each(ORG_PRESETS)("returns the full feature map for the %s preset", (preset) => {
    expect(buildPresetFeatureMap(preset)).toEqual(EXPECTED_PRESET_FEATURES[preset]);
  });

  it("keeps the theme_camp preset unchanged", () => {
    expect(buildPresetFeatureMap("theme_camp")).toEqual({
      ApplicationWorkflow: true,
      ShelterManagement: true,
      ShiftScheduling: true,
      DuesPayments: true,
      KitchenManagement: true,
      DocumentManagement: true,
      BudgetManagement: true,
      VehicleRegistration: false,
      CrewManagement: false,
      SummerCamp: true,
      ContentEditor: true,
      InventoryManagement: true,
      TasksManagement: true,
      VendorManagement: true,
      CampCheckin: true,
      AdminTeams: true,
      BikeRentals: false,
      Packing: true,
      PlayaResources: true,
    });
  });

  it("gives the nonprofit preset an explicit rule for every feature", () => {
    const ruled = new Set(buildPresetFeatures("nonprofit").rules.map((rule) => rule.subject));
    for (const feature of ORG_FEATURES) expect(ruled.has(feature)).toBe(true);
  });

  it("disables camp-only modules for the nonprofit preset", () => {
    const map = buildPresetFeatureMap("nonprofit");
    for (const feature of [
      "ShelterManagement",
      "KitchenManagement",
      "SummerCamp",
      "CampCheckin",
      "BikeRentals",
      "VehicleRegistration",
      "CrewManagement",
      "InventoryManagement",
      "Packing",
      "PlayaResources",
    ] as const) {
      expect(map[feature]).toBe(false);
    }
  });
});
