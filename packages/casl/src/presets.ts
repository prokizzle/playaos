import { AbilityBuilder, createMongoAbility } from "@casl/ability";

import { type AppAbility, ORG_FEATURES, type OrgFeature } from "./abilities";

export const ORG_PRESETS = [
  "theme_camp",
  "art_car",
  "mutant_vehicle",
  "festival_camp",
  "regional_camp",
  "membership",
  "nonprofit",
  "operations",
  "lite",
  "other",
] as const;

export type OrgPreset = (typeof ORG_PRESETS)[number];

/**
 * Returns the default org feature abilities for a given preset.
 * Stored as JSONB in organizations.features at registration time.
 */
export function buildPresetFeatures(preset: OrgPreset) {
  const { can, cannot, build } = new AbilityBuilder<AppAbility>(createMongoAbility);

  // All presets get these base features
  can("access", "ShiftScheduling");
  can("access", "DuesPayments");
  can("access", "DocumentManagement");
  can("access", "ContentEditor");
  // Playa-specific member resources. On by default so existing presets keep them; a preset
  // that has no use for them turns them off explicitly.
  can("access", "Packing");
  can("access", "PlayaResources");

  switch (preset) {
    case "theme_camp":
      can("access", "ApplicationWorkflow");
      can("access", "ShelterManagement");
      can("access", "KitchenManagement");
      can("access", "BudgetManagement");
      can("access", "SummerCamp");
      can("access", "InventoryManagement");
      can("access", "TasksManagement");
      can("access", "VendorManagement");
      can("access", "CampCheckin");
      can("access", "AdminTeams");
      cannot("access", "VehicleRegistration");
      cannot("access", "CrewManagement");
      cannot("access", "BikeRentals");
      break;

    case "art_car":
      can("access", "VehicleRegistration");
      can("access", "CrewManagement");
      cannot("access", "ApplicationWorkflow");
      cannot("access", "ShelterManagement");
      cannot("access", "KitchenManagement");
      cannot("access", "SummerCamp");
      cannot("access", "InventoryManagement");
      cannot("access", "TasksManagement");
      cannot("access", "VendorManagement");
      cannot("access", "CampCheckin");
      cannot("access", "AdminTeams");
      cannot("access", "BikeRentals");
      break;

    case "mutant_vehicle":
      can("access", "VehicleRegistration");
      can("access", "CrewManagement");
      cannot("access", "ApplicationWorkflow");
      cannot("access", "ShelterManagement");
      cannot("access", "KitchenManagement");
      cannot("access", "SummerCamp");
      cannot("access", "InventoryManagement");
      cannot("access", "TasksManagement");
      cannot("access", "VendorManagement");
      cannot("access", "CampCheckin");
      cannot("access", "AdminTeams");
      cannot("access", "BikeRentals");
      break;

    case "regional_camp":
      can("access", "ApplicationWorkflow");
      can("access", "ShelterManagement");
      can("access", "KitchenManagement");
      can("access", "BudgetManagement");
      can("access", "InventoryManagement");
      can("access", "TasksManagement");
      can("access", "VendorManagement");
      can("access", "CampCheckin");
      can("access", "AdminTeams");
      cannot("access", "VehicleRegistration");
      cannot("access", "CrewManagement");
      cannot("access", "SummerCamp");
      cannot("access", "BikeRentals");
      break;

    case "membership":
      cannot("access", "ApplicationWorkflow");
      cannot("access", "ShelterManagement");
      cannot("access", "KitchenManagement");
      cannot("access", "BudgetManagement");
      cannot("access", "VehicleRegistration");
      cannot("access", "CrewManagement");
      cannot("access", "SummerCamp");
      cannot("access", "InventoryManagement");
      cannot("access", "TasksManagement");
      cannot("access", "VendorManagement");
      cannot("access", "CampCheckin");
      cannot("access", "AdminTeams");
      cannot("access", "BikeRentals");
      break;

    case "nonprofit":
      // General nonprofit event operations (ADR-128): keep the shared operational
      // modules, explicitly disable camp-only ones (absent flags mean enabled).
      can("access", "ApplicationWorkflow");
      can("access", "BudgetManagement");
      can("access", "TasksManagement");
      can("access", "VendorManagement");
      can("access", "AdminTeams");
      cannot("access", "ShelterManagement");
      cannot("access", "KitchenManagement");
      cannot("access", "VehicleRegistration");
      cannot("access", "CrewManagement");
      cannot("access", "SummerCamp");
      cannot("access", "InventoryManagement");
      cannot("access", "CampCheckin");
      cannot("access", "BikeRentals");
      cannot("access", "Packing");
      cannot("access", "PlayaResources");
      break;

    case "operations":
      can("access", "BudgetManagement");
      can("access", "InventoryManagement");
      can("access", "TasksManagement");
      can("access", "VendorManagement");
      can("access", "AdminTeams");
      cannot("access", "ApplicationWorkflow");
      cannot("access", "ShelterManagement");
      cannot("access", "KitchenManagement");
      cannot("access", "VehicleRegistration");
      cannot("access", "CrewManagement");
      cannot("access", "SummerCamp");
      cannot("access", "CampCheckin");
      cannot("access", "BikeRentals");
      break;

    case "lite":
      cannot("access", "ApplicationWorkflow");
      cannot("access", "ShelterManagement");
      cannot("access", "KitchenManagement");
      cannot("access", "BudgetManagement");
      cannot("access", "VehicleRegistration");
      cannot("access", "CrewManagement");
      cannot("access", "SummerCamp");
      cannot("access", "InventoryManagement");
      cannot("access", "TasksManagement");
      cannot("access", "VendorManagement");
      cannot("access", "CampCheckin");
      cannot("access", "AdminTeams");
      cannot("access", "BikeRentals");
      break;

    case "festival_camp":
    case "other":
      can("access", "ApplicationWorkflow");
      can("access", "ShelterManagement");
      can("access", "BudgetManagement");
      can("access", "TasksManagement");
      can("access", "VendorManagement");
      can("access", "AdminTeams");
      cannot("access", "VehicleRegistration");
      cannot("access", "KitchenManagement");
      cannot("access", "SummerCamp");
      cannot("access", "InventoryManagement");
      cannot("access", "CampCheckin");
      cannot("access", "BikeRentals");
      break;
  }

  return build();
}

/** Plain feature map for persistence and effective event capability checks. */
export function buildPresetFeatureMap(preset: OrgPreset): Record<OrgFeature, boolean> {
  const ability = buildPresetFeatures(preset);
  return Object.fromEntries(ORG_FEATURES.map((feature) => [feature, ability.can("access", feature)])) as Record<
    OrgFeature,
    boolean
  >;
}

/**
 * Default within-org role abilities seeded at org creation.
 * Stored in org_abilities table; can be customized per org by super admins.
 */
export const DEFAULT_ROLE_ABILITIES: Record<string, Array<{ action: string; subject: string; inverted?: boolean }>> = {
  super_admin: [{ action: "manage", subject: "all" }],
  admin: [
    { action: "manage", subject: "Member" },
    { action: "manage", subject: "Application" },
    { action: "manage", subject: "Shift" },
    { action: "manage", subject: "Shelter" },
    { action: "manage", subject: "Payment" },
    { action: "manage", subject: "Document" },
    { action: "manage", subject: "Budget" },
    { action: "manage", subject: "Vehicle" },
    { action: "read", subject: "Directory" },
    { action: "manage", subject: "Announcement" },
    { action: "read", subject: "OrgContent" },
    { action: "read", subject: "EmailTemplate" },
    { action: "read", subject: "OrgSettings" },
  ],
  member: [
    { action: "read", subject: "Shift" },
    { action: "signup", subject: "Shift" },
    { action: "read", subject: "Directory" },
    { action: "read", subject: "Document" },
    { action: "read", subject: "Announcement" },
  ],
  applicant: [{ action: "read", subject: "Announcement" }],
  content_editor: [
    { action: "manage", subject: "OrgContent" },
    { action: "manage", subject: "EmailTemplate" },
    { action: "read", subject: "Member" },
  ],
};
