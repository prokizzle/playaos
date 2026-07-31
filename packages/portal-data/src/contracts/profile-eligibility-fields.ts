/**
 * Registry of profile-source fields available to the tier-eligibility rule
 * builder. The rule builder UI uses this list to populate its "field" dropdown
 * and (where applicable) the value selector for enum fields.
 *
 * The `field` value MUST match the key used in `EligibilityContext.profile`
 * (see `packages/portal-data/src/services/eligibility.ts`). Adding a new entry
 * here surfaces the field in the admin UI; it does not change evaluation.
 */
export interface ProfileEligibilityField {
  /** Profile column or derived attribute name (matches the key in EligibilityContext.profile). */
  field: string;
  /** Human display label for the rule-builder dropdown. */
  label: string;
  /** Data shape. `enum_values` provided for select; absent = free-form. */
  type: "boolean" | "enum";
  enumValues?: ReadonlyArray<{ value: string; label: string }>;
}

// Canonical transportMode values come from the DB enum
// (`pgEnum("transport_mode", …)` in `packages/db/src/schema/schema.ts`). The
// "unsure" sentinel is stored as `null`, so it is intentionally excluded from
// the rule-builder value list.
export const PROFILE_ELIGIBILITY_FIELDS: ReadonlyArray<ProfileEligibilityField> = [
  {
    field: "transportMode",
    label: "Transport mode",
    type: "enum",
    enumValues: [
      { value: "personal_vehicle", label: "Driving (personal vehicle)" },
      { value: "rv", label: "Driving (RV)" },
      { value: "rideshare", label: "Carpool / Rideshare" },
      { value: "burner_bus", label: "Burner Bus" },
      { value: "burner_air", label: "Burner Air (charter flight)" },
      { value: "private_plane", label: "Private Plane" },
      { value: "other", label: "Other" },
    ],
  },
] as const;
