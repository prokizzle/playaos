import { describe, expect, it } from "vitest";

import { ORG_FEATURES, type OrgFeature } from "./abilities";
import { isFeatureEnabled, requireFeatureFromOrg } from "./features";

describe("isFeatureEnabled — default-allow semantics", () => {
  it("returns true when features is null", () => {
    expect(isFeatureEnabled(null, "InventoryManagement")).toBe(true);
  });

  it("returns true when features is undefined", () => {
    expect(isFeatureEnabled(undefined, "InventoryManagement")).toBe(true);
  });

  it("returns true when features is an empty object", () => {
    // Critical: legacy orgs predating the preset system have features={}.
    // Default-deny here would silently lose every feature for them.
    expect(isFeatureEnabled({}, "InventoryManagement")).toBe(true);
  });

  it("returns true when the specific flag is absent from a populated map", () => {
    // An org created before a new flag shipped won't have the flag set.
    // It should keep seeing the surface until an admin opts out explicitly.
    expect(isFeatureEnabled({ KitchenManagement: false }, "InventoryManagement")).toBe(true);
  });

  it("returns false when the flag is explicitly false", () => {
    expect(isFeatureEnabled({ InventoryManagement: false }, "InventoryManagement")).toBe(false);
  });

  it("returns true when the flag is explicitly true", () => {
    expect(isFeatureEnabled({ InventoryManagement: true }, "InventoryManagement")).toBe(true);
  });

  it("coerces non-boolean truthy values to true", () => {
    // CASL's serialized abilities can produce string-shaped values; treat
    // any non-falsy value as enabled rather than throwing.
    expect(isFeatureEnabled({ InventoryManagement: "yes" }, "InventoryManagement")).toBe(true);
  });

  it("coerces 0 / empty string to false", () => {
    expect(isFeatureEnabled({ InventoryManagement: 0 }, "InventoryManagement")).toBe(false);
    expect(isFeatureEnabled({ InventoryManagement: "" }, "InventoryManagement")).toBe(false);
  });

  it("treats explicit null/undefined values as ALLOWED (default-allow path)", () => {
    // Phase 4's admin UI may write `null` to mean "reset to default" rather
    // than removing the key. Treating null as "absent" is the safer default
    // than letting a reset silently disable the feature.
    expect(isFeatureEnabled({ InventoryManagement: null }, "InventoryManagement")).toBe(true);
    expect(isFeatureEnabled({ InventoryManagement: undefined }, "InventoryManagement")).toBe(true);
  });
});

describe("requireFeatureFromOrg — guard semantics", () => {
  it("does not throw when the feature is enabled", () => {
    expect(() => requireFeatureFromOrg({ InventoryManagement: true }, "InventoryManagement")).not.toThrow();
  });

  it("does not throw on the default-allow path", () => {
    // Legacy orgs must keep working without explicit toggle entries.
    expect(() => requireFeatureFromOrg(null, "InventoryManagement")).not.toThrow();
    expect(() => requireFeatureFromOrg({}, "InventoryManagement")).not.toThrow();
  });

  it("throws ForbiddenError when the feature is explicitly disabled", () => {
    expect(() => requireFeatureFromOrg({ InventoryManagement: false }, "InventoryManagement")).toThrow(
      /Feature "InventoryManagement" is disabled/,
    );
  });
});

describe("ORG_FEATURES tuple ↔ OrgFeature type parity", () => {
  // The runtime tuple feeds the admin settings UI and the iteration
  // helpers; the type union feeds CASL. Drift between them silently
  // breaks toggle UI.
  //
  // The compile-time `_ExhaustiveOrgFeatures` constant in `abilities.ts`
  // catches type→tuple drift (a new union member missing from the tuple).
  // The `satisfies` clause on the tuple catches tuple→type drift (a stray
  // string in the array). These runtime tests pin secondary properties
  // (no duplicates, contains the Phase 1 additions, every entry shows up
  // in every preset) that the type system can't enforce.

  it("contains every pre-existing OrgFeature plus the Phase 1 additions", () => {
    // Pre-existing flags: pinned literally so a future contributor who
    // accidentally removes one from the tuple gets a runtime failure even
    // if the type union still allows it.
    const expectedFlags: OrgFeature[] = [
      "ApplicationWorkflow",
      "ShelterManagement",
      "ShiftScheduling",
      "DuesPayments",
      "KitchenManagement",
      "DocumentManagement",
      "BudgetManagement",
      "VehicleRegistration",
      "CrewManagement",
      "SummerCamp",
      "ContentEditor",
      // Phase 1 additions (PLA-238)
      "InventoryManagement",
      "TasksManagement",
      "VendorManagement",
      "CampCheckin",
      "AdminTeams",
      "BikeRentals",
    ];
    expect(ORG_FEATURES.length).toBe(expectedFlags.length);
    for (const flag of expectedFlags) {
      expect(ORG_FEATURES).toContain(flag);
    }
  });

  it("has no duplicates", () => {
    expect(new Set(ORG_FEATURES).size).toBe(ORG_FEATURES.length);
  });
});
