import { createMongoAbility, type ForcedSubject, type MongoAbility, type RawRuleOf } from "@casl/ability";

// ─── Layer 1: Org features (platform-level) ─────────────────────────────────
// These represent what features an org has access to (gated by preset/plan).
//
// Six new flags landed in PLA-238 Phase 1 to cover WAFW-254-removed admin
// surfaces. They're declared here but not yet gated at nav/page/action
// layers — that's Phases 2–5. Defaults live in `presets.ts`, and
// `isFeatureEnabled()` in `./features.ts` is the canonical runtime check.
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
  | "ContentEditor"
  | "InventoryManagement"
  | "TasksManagement"
  | "VendorManagement"
  | "CampCheckin"
  | "AdminTeams"
  | "BikeRentals"
  | "Packing"
  | "PlayaResources";

// All OrgFeature values as a runtime tuple. Keep in lockstep with the type
// union — used by the admin settings UI to iterate flags and by tests to
// assert defaults per preset.
//
// The `satisfies` clause catches tuple→type drift (a non-OrgFeature string
// appearing in the array). The `_ExhaustiveCheck` constant below catches
// the reverse direction (a new union member missing from the tuple) at
// compile time, so neither side can drift without a TS error.
export const ORG_FEATURES = [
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
  "InventoryManagement",
  "TasksManagement",
  "VendorManagement",
  "CampCheckin",
  "AdminTeams",
  "BikeRentals",
  "Packing",
  "PlayaResources",
] as const satisfies readonly OrgFeature[];

// Compile-time exhaustiveness: `Exclude<A, B>` is `never` only when every
// member of A is in B. If a new OrgFeature value is added to the union but
// missing from ORG_FEATURES above, the Exclude resolves to that flag (e.g.
// `"NewFlag"`), which fails the `T extends never` constraint and breaks
// the build.
//
// Earlier attempts assigned `null as never` to a typed constant — that
// silently passed because `never` is TS's bottom type and assignable to
// everything. This generic-constraint pattern is the correct shape: only
// `never` extends `never`, so any drift produces a compile error here.
type _AssertNever<T extends never> = T;
type _OrgFeaturesExhaustive = _AssertNever<Exclude<OrgFeature, (typeof ORG_FEATURES)[number]>>;
// Reference the alias so `noUnusedLocals` doesn't flag it; this line has
// no runtime effect.
export type __OrgFeaturesExhaustivenessProof = _OrgFeaturesExhaustive;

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
export type AppAbility = MongoAbility<[OrgAction, OrgFeature | OrgSubject | ForcedSubject<OrgSubject>]>;

/** Construct an AppAbility from raw rules (CASL v7 factory; replaces the removed PureAbility class). */
export function createAppAbility(rules: RawRuleOf<AppAbility>[] = []): AppAbility {
  return createMongoAbility<AppAbility>(rules);
}
