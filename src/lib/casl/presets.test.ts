import { describe, expect, it } from "vitest";

import { buildPresetFeatures, DEFAULT_ROLE_ABILITIES, type OrgPreset } from "./presets";

// ─── Helpers ──────────────────────────────────────────────────────────────────

const BASE_FEATURES = ["ShiftScheduling", "DuesPayments", "DocumentManagement", "ContentEditor"] as const;

const ALL_OPTIONAL_FEATURES = [
  "ApplicationWorkflow",
  "ShelterManagement",
  "KitchenManagement",
  "BudgetManagement",
  "VehicleRegistration",
  "CrewManagement",
  "SummerCamp",
  // PLA-238 Phase 1 additions — every preset must explicitly allow or deny
  // each, so they belong in the deny-everything-by-default presets (membership,
  // lite) and are tested per-preset elsewhere in this file.
  "InventoryManagement",
  "TasksManagement",
  "VendorManagement",
  "CampCheckin",
  "AdminTeams",
  "BikeRentals",
] as const;

function expectBaseFeatures(ability: ReturnType<typeof buildPresetFeatures>) {
  for (const feature of BASE_FEATURES) {
    expect(ability.can("access", feature)).toBe(true);
  }
}

function expectFeatureState(ability: ReturnType<typeof buildPresetFeatures>, allowed: string[], denied: string[]) {
  for (const feature of allowed) {
    // biome-ignore lint/suspicious/noExplicitAny: testing dynamic feature strings
    expect(ability.can("access", feature as any)).toBe(true);
  }
  for (const feature of denied) {
    // biome-ignore lint/suspicious/noExplicitAny: testing dynamic feature strings
    expect(ability.can("access", feature as any)).toBe(false);
  }
}

// ─── buildPresetFeatures ──────────────────────────────────────────────────────

describe("buildPresetFeatures", () => {
  describe("base features (all presets)", () => {
    const presets: OrgPreset[] = [
      "theme_camp",
      "art_car",
      "mutant_vehicle",
      "festival_camp",
      "regional_camp",
      "membership",
      "operations",
      "lite",
      "other",
    ];

    it.each(presets)('"%s" includes all base features', (preset) => {
      const ability = buildPresetFeatures(preset);
      expectBaseFeatures(ability);
    });
  });

  describe("theme_camp", () => {
    it("enables camp-specific features and disables vehicle/crew", () => {
      const ability = buildPresetFeatures("theme_camp");
      expectFeatureState(
        ability,
        ["ApplicationWorkflow", "ShelterManagement", "KitchenManagement", "BudgetManagement", "SummerCamp"],
        ["VehicleRegistration", "CrewManagement"],
      );
    });

    it("enables the PLA-238 admin-surface flags except BikeRentals", () => {
      const ability = buildPresetFeatures("theme_camp");
      expectFeatureState(
        ability,
        ["InventoryManagement", "TasksManagement", "VendorManagement", "CampCheckin", "AdminTeams"],
        ["BikeRentals"],
      );
    });
  });

  describe("art_car", () => {
    it("enables vehicle and crew features, disables camp features", () => {
      const ability = buildPresetFeatures("art_car");
      expectFeatureState(
        ability,
        ["VehicleRegistration", "CrewManagement"],
        ["ApplicationWorkflow", "ShelterManagement", "KitchenManagement", "SummerCamp"],
      );
    });

    it("does not explicitly enable BudgetManagement (falls through as allowed by base omission)", () => {
      const ability = buildPresetFeatures("art_car");
      // BudgetManagement is neither explicitly can nor cannot — CASL defaults to false
      expect(ability.can("access", "BudgetManagement")).toBe(false);
    });

    it("disables every PLA-238 admin-surface flag (vehicle-only preset)", () => {
      const ability = buildPresetFeatures("art_car");
      expectFeatureState(
        ability,
        [],
        ["InventoryManagement", "TasksManagement", "VendorManagement", "CampCheckin", "AdminTeams", "BikeRentals"],
      );
    });
  });

  describe("mutant_vehicle", () => {
    it("has the same feature set as art_car", () => {
      const ability = buildPresetFeatures("mutant_vehicle");
      expectFeatureState(
        ability,
        ["VehicleRegistration", "CrewManagement"],
        ["ApplicationWorkflow", "ShelterManagement", "KitchenManagement", "SummerCamp"],
      );
    });
  });

  describe("regional_camp", () => {
    it("enables camp features but disables vehicle/crew/summer-camp", () => {
      const ability = buildPresetFeatures("regional_camp");
      expectFeatureState(
        ability,
        ["ApplicationWorkflow", "ShelterManagement", "KitchenManagement", "BudgetManagement"],
        ["VehicleRegistration", "CrewManagement", "SummerCamp"],
      );
    });

    it("enables the PLA-238 admin-surface flags except BikeRentals", () => {
      const ability = buildPresetFeatures("regional_camp");
      expectFeatureState(
        ability,
        ["InventoryManagement", "TasksManagement", "VendorManagement", "CampCheckin", "AdminTeams"],
        ["BikeRentals"],
      );
    });
  });

  describe("membership", () => {
    it("disables all optional features", () => {
      const ability = buildPresetFeatures("membership");
      expectFeatureState(ability, [], [...ALL_OPTIONAL_FEATURES]);
    });
  });

  describe("operations", () => {
    it("enables BudgetManagement + ops admin-surface flags, disables everything else", () => {
      const ability = buildPresetFeatures("operations");
      expectFeatureState(
        ability,
        ["BudgetManagement", "InventoryManagement", "TasksManagement", "VendorManagement", "AdminTeams"],
        [
          "ApplicationWorkflow",
          "ShelterManagement",
          "KitchenManagement",
          "VehicleRegistration",
          "CrewManagement",
          "SummerCamp",
          "CampCheckin",
          "BikeRentals",
        ],
      );
    });
  });

  describe("lite", () => {
    it("disables all optional features (same as membership)", () => {
      const ability = buildPresetFeatures("lite");
      expectFeatureState(ability, [], [...ALL_OPTIONAL_FEATURES]);
    });
  });

  describe("festival_camp", () => {
    it("enables application, shelter, and budget but not kitchen/vehicle/summer-camp", () => {
      const ability = buildPresetFeatures("festival_camp");
      expectFeatureState(
        ability,
        ["ApplicationWorkflow", "ShelterManagement", "BudgetManagement"],
        ["VehicleRegistration", "KitchenManagement", "SummerCamp"],
      );
    });

    it("does not enable CrewManagement (not mentioned in preset)", () => {
      const ability = buildPresetFeatures("festival_camp");
      expect(ability.can("access", "CrewManagement")).toBe(false);
    });

    it("enables the PLA-238 admin-surface flags except inventory/checkin/bikes", () => {
      const ability = buildPresetFeatures("festival_camp");
      expectFeatureState(
        ability,
        ["TasksManagement", "VendorManagement", "AdminTeams"],
        ["InventoryManagement", "CampCheckin", "BikeRentals"],
      );
    });
  });

  describe("other", () => {
    it("has the same feature set as festival_camp", () => {
      const festivalAbility = buildPresetFeatures("festival_camp");
      const otherAbility = buildPresetFeatures("other");

      for (const feature of ALL_OPTIONAL_FEATURES) {
        expect(otherAbility.can("access", feature)).toBe(festivalAbility.can("access", feature));
      }
    });
  });

  describe("return value", () => {
    it("returns a CASL ability instance", () => {
      const ability = buildPresetFeatures("theme_camp");
      expect(ability).toBeDefined();
      expect(typeof ability.can).toBe("function");
      expect(typeof ability.cannot).toBe("function");
    });
  });
});

// ─── DEFAULT_ROLE_ABILITIES ───────────────────────────────────────────────────

describe("DEFAULT_ROLE_ABILITIES", () => {
  it("defines exactly five roles", () => {
    expect(Object.keys(DEFAULT_ROLE_ABILITIES)).toHaveLength(5);
    expect(Object.keys(DEFAULT_ROLE_ABILITIES).sort()).toEqual(
      ["admin", "applicant", "content_editor", "member", "super_admin"].sort(),
    );
  });

  describe("super_admin", () => {
    it("has a single manage-all rule", () => {
      expect(DEFAULT_ROLE_ABILITIES.super_admin).toEqual([{ action: "manage", subject: "all" }]);
    });
  });

  describe("admin", () => {
    it("can manage core resources", () => {
      const subjects = DEFAULT_ROLE_ABILITIES.admin.filter((r) => r.action === "manage").map((r) => r.subject);
      expect(subjects).toContain("Member");
      expect(subjects).toContain("Application");
      expect(subjects).toContain("Shift");
      expect(subjects).toContain("Shelter");
      expect(subjects).toContain("Payment");
      expect(subjects).toContain("Document");
      expect(subjects).toContain("Budget");
      expect(subjects).toContain("Vehicle");
      expect(subjects).toContain("Announcement");
    });

    it("has read-only access to Directory, OrgContent, EmailTemplate, OrgSettings", () => {
      const readSubjects = DEFAULT_ROLE_ABILITIES.admin.filter((r) => r.action === "read").map((r) => r.subject);
      expect(readSubjects).toContain("Directory");
      expect(readSubjects).toContain("OrgContent");
      expect(readSubjects).toContain("EmailTemplate");
      expect(readSubjects).toContain("OrgSettings");
    });

    it("has no inverted rules", () => {
      const inverted = DEFAULT_ROLE_ABILITIES.admin.filter((r) => r.inverted);
      expect(inverted).toHaveLength(0);
    });
  });

  describe("member", () => {
    it("can read shifts, directory, documents, and announcements", () => {
      const readSubjects = DEFAULT_ROLE_ABILITIES.member.filter((r) => r.action === "read").map((r) => r.subject);
      expect(readSubjects).toContain("Shift");
      expect(readSubjects).toContain("Directory");
      expect(readSubjects).toContain("Document");
      expect(readSubjects).toContain("Announcement");
    });

    it("can signup for shifts", () => {
      const signupRules = DEFAULT_ROLE_ABILITIES.member.filter((r) => r.action === "signup");
      expect(signupRules).toEqual([{ action: "signup", subject: "Shift" }]);
    });

    it("cannot manage any resource", () => {
      const manageRules = DEFAULT_ROLE_ABILITIES.member.filter((r) => r.action === "manage");
      expect(manageRules).toHaveLength(0);
    });
  });

  describe("applicant", () => {
    it("can only read announcements", () => {
      expect(DEFAULT_ROLE_ABILITIES.applicant).toEqual([{ action: "read", subject: "Announcement" }]);
    });
  });

  describe("content_editor", () => {
    it("can manage OrgContent and EmailTemplate", () => {
      const manageSubjects = DEFAULT_ROLE_ABILITIES.content_editor
        .filter((r) => r.action === "manage")
        .map((r) => r.subject);
      expect(manageSubjects).toContain("OrgContent");
      expect(manageSubjects).toContain("EmailTemplate");
    });

    it("can read Members", () => {
      const readSubjects = DEFAULT_ROLE_ABILITIES.content_editor
        .filter((r) => r.action === "read")
        .map((r) => r.subject);
      expect(readSubjects).toContain("Member");
    });

    it("has exactly 3 rules", () => {
      expect(DEFAULT_ROLE_ABILITIES.content_editor).toHaveLength(3);
    });
  });
});
