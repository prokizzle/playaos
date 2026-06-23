/**
 * Seeded WAFW→PlayaOS default mapping plan (PLA-831), reconstructed from the port-time deltas.
 * The early migrations (00024/00025/00064) are now placeholder stubs — the load-bearing evidence
 * lives in the consolidated `supabase/migrations/20260420072325_remote_schema.sql` and the
 * constraint names that survived the renames:
 *   - members → profiles               (profiles.id = members.auth_user_id)
 *   - *_member_id → *_user_id           (value-remapped through profiles; `*_member_id` names survive
 *                                        on e.g. bike_rentals)
 *   - emergency_contact → 3 columns     (emergency_contact + the 3 split columns coexist in schema)
 *   - name → first_name/last_name       (name is GENERATED in PlayaOS — never written)
 *   - payment_line_items → dues_payments (the `payment_line_items_*_fkey` names survive on dues_payments)
 *
 * It is a BEST-GUESS seed, not a final contract. Same-name source columns are auto-copied by the
 * engine, so this plan only encodes the non-trivial deltas (splits, generated, org_id stamps,
 * member-FK remaps, fan-outs). The operator reviews/overrides it against the live source schema
 * (captured by PLA-830). Assumptions an operator may need to fix:
 *   - WAFW table names for member_camp_years / applications / payments / shelters /
 *     shelter_assignments are assumed identical to PlayaOS (OPEN — needs a real WAFW project).
 *   - Parent→child id linkage (e.g. dues_payments.payment_id → the imported payment) is the execute
 *     engine's concern (PLA-835), not a member-FK remap, so it is intentionally absent here.
 */

import type { MappingPlan, TableMapping } from "./migration-mapping-types";

/** org_id is NOT NULL on every tenant table and has no WAFW source — the engine stamps the org. */
const ORG_ID_STAMP = { kind: "org_id", targetColumn: "org_id" } as const;

const PROFILES: TableMapping = {
  sourceTable: "members",
  targetTable: "profiles",
  enabled: true,
  // 00024: profiles.id is the member's existing Supabase auth user id (orphan fallback = create
  // an auth user at execute time — PLA-835).
  idStrategy: { kind: "source_column", column: "auth_user_id" },
  columns: [
    {
      kind: "split",
      sourceColumn: "name",
      transform: "split_name_on_first_space",
      targetColumns: ["first_name", "last_name"],
    },
    {
      kind: "split",
      sourceColumn: "emergency_contact",
      transform: "parse_emergency_contact",
      targetColumns: ["emergency_contact_name", "emergency_contact_relationship", "emergency_contact_phone"],
    },
    { kind: "generated", targetColumn: "referral_code", generator: "referral_code" },
    ORG_ID_STAMP,
  ],
  fkRemaps: [
    {
      sourceColumn: "referred_by_member_id",
      targetColumn: "referred_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
  ],
  fanouts: [
    {
      sourceColumn: "fee_tier_id",
      targetTable: "fee_assignments",
      whenNull: "skip",
      parentUserIdColumn: "user_id",
      yearColumn: "year",
      yearFrom: "year_joined_or_created_at",
      columns: [{ kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" }, ORG_ID_STAMP],
    },
    {
      sourceColumn: "discount_code_id",
      targetTable: "discounts_applied",
      whenNull: "skip",
      parentUserIdColumn: "user_id",
      yearColumn: "year",
      yearFrom: "year_joined_or_created_at",
      columns: [{ kind: "copy", sourceColumn: "discount_code_id", targetColumn: "discount_code_id" }, ORG_ID_STAMP],
    },
  ],
};

const MEMBER_CAMP_YEARS: TableMapping = {
  sourceTable: "member_camp_years",
  targetTable: "member_camp_years",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [ORG_ID_STAMP],
  // A year row without its member is meaningless — skip if the member can't be resolved.
  fkRemaps: [
    {
      sourceColumn: "member_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "skip_row",
    },
  ],
};

const APPLICATIONS: TableMapping = {
  sourceTable: "applications",
  targetTable: "applications",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [ORG_ID_STAMP],
  fkRemaps: [
    {
      sourceColumn: "member_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "skip_row",
    },
    {
      sourceColumn: "referred_by_member_id",
      targetColumn: "referred_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
    {
      sourceColumn: "reviewed_by_member_id",
      targetColumn: "reviewed_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
    {
      sourceColumn: "decision_made_by_member_id",
      targetColumn: "decision_made_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
  ],
};

const PAYMENTS: TableMapping = {
  sourceTable: "payments",
  targetTable: "payments",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [ORG_ID_STAMP],
  // payments.user_id is nullable — a payment with an unresolvable member keeps a null member.
  fkRemaps: [
    {
      sourceColumn: "member_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
  ],
};

const DUES_PAYMENTS: TableMapping = {
  sourceTable: "payment_line_items", // renamed to dues_payments during the port
  targetTable: "dues_payments",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [ORG_ID_STAMP],
  fkRemaps: [
    {
      sourceColumn: "member_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
    {
      sourceColumn: "paid_by_member_id",
      targetColumn: "paid_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
  ],
};

const SHELTERS: TableMapping = {
  sourceTable: "shelters",
  targetTable: "shelters",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [ORG_ID_STAMP],
  fkRemaps: [
    // owner_user_id is NOT NULL — a shelter whose owner can't be resolved can't be inserted, so
    // skip the row (the FK's ON DELETE SET NULL governs deletes, not insert nullability).
    {
      sourceColumn: "owner_member_id",
      targetColumn: "owner_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "skip_row",
    },
    // rv_dues_payer_user_id is nullable — set_null is fine.
    {
      sourceColumn: "rv_dues_payer_member_id",
      targetColumn: "rv_dues_payer_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
  ],
};

const SHELTER_ASSIGNMENTS: TableMapping = {
  sourceTable: "shelter_assignments",
  targetTable: "shelter_assignments",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [ORG_ID_STAMP],
  // user_id is NOT NULL and CASCADE — an assignment without its member can't exist.
  fkRemaps: [
    {
      sourceColumn: "member_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "skip_row",
    },
  ],
};

/** The seeded WAFW default mapping plan. */
export const WAFW_DEFAULT_PLAN: MappingPlan = {
  version: 1,
  sourceProfile: "wafw",
  unmappedSourcePolicy: "warn",
  tables: [PROFILES, MEMBER_CAMP_YEARS, APPLICATIONS, PAYMENTS, DUES_PAYMENTS, SHELTERS, SHELTER_ASSIGNMENTS],
};
