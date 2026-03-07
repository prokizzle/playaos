import { type AbilityClass, PureAbility } from "@casl/ability";

// ─── Layer 1: Org features (platform-level) ─────────────────────────────────
// These represent what features an org has access to (gated by preset/plan)
export type OrgFeature =
  | "ApplicationWorkflow"
  | "ShelterManagement"
  | "ShiftScheduling"
  | "DuesPayments"
  | "KitchenManagement"
  | "DocumentManagement"
  | "BudgetManagement"
  | "VehicleRegistration"
  | "CrewManagement"
  | "SummerCamp"
  | "ContentEditor";

// ─── Layer 2: Within-org subjects (portal-level) ────────────────────────────
// These represent what resources a user can act on within an org
export type OrgSubject =
  | "Member"
  | "Application"
  | "Shift"
  | "Shelter"
  | "Payment"
  | "Document"
  | "Budget"
  | "Vehicle"
  | "Directory"
  | "Announcement"
  | "OrgContent"
  | "EmailTemplate"
  | "OrgSettings";

export type OrgAction = "read" | "create" | "update" | "delete" | "manage" | "access" | "signup";

// Combined ability type used throughout the app
export type AppAbility = PureAbility<[OrgAction, OrgFeature | OrgSubject]>;
export const AppAbility = PureAbility as AbilityClass<AppAbility>;
