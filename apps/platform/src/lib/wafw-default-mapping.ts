/**
 * Seeded WAFW→PlayaOS default mapping plan (PLA-831), reconciled against the **live** Waffles source
 * (2026-10-04 introspection of project `exampleprojectrefbbb`).
 *
 * The original seed was reconstructed from the port-time deltas (`members → profiles`,
 * `*_member_id → *_user_id`, `payment_line_items → dues_payments`). But the live Waffles database has
 * since applied those same renames itself (`00025_migrate_fks_to_user_id`,
 * `00026_rename_members_to_backup`, `00058_restructure_dues_tracking`), so the source is already
 * column-compatible with PlayaOS and the only universal delta is the missing `org_id`. Key facts:
 *   - identity lives on `profiles`; `profiles.id` **is** the source auth user id
 *   - `payment_line_items` is already `dues_payments`
 *   - FK columns are already `*_user_id`, not `*_member_id`
 *   - no discount tables exist in the source (the discount feature is PlayaOS-only)
 * The old `members`-shaped assumptions produced "required column … has no mapping" errors and 12
 * "will be dropped" warnings (the real `*_user_id` columns were being orphaned by remaps that pointed
 * at non-existent `*_member_id` columns).
 *
 * Cross-cutting deltas that remain, and how this plan handles them:
 *   - `org_id` (NOT NULL, no source) → stamped on every table ({@link ORG_ID_STAMP}).
 *   - profile identity → {@link PROFILES} uses `auth_provisioned`: the execute engine provisions (or
 *     links) a **target** auth user for every member and uses the resolved id as `profiles.id`, so
 *     `profiles.id = supabase_user_id = target auth id`. Every `*_user_id` FK is remapped through that
 *     id (same-name columns would otherwise copy the *source* id, which is not a target auth user).
 *   - `profiles.name` is GENERATED in PlayaOS → never written; `first_name`/`last_name` auto-copy.
 *
 * Deliberately out of scope (flagged, not silently dropped): `user_profiles → suppressed_addresses`
 * (dual-reason fan-out) and `discounts_applied` (the source has no discount tables).
 * `givebutter_integrations` is also excluded deliberately — it holds API keys/webhook secrets, which
 * belong in the target's own integration config, not a data copy.
 */

import type { MappingPlan, TableMapping } from "./migration-mapping-types";

/** org_id is NOT NULL on every tenant table and has no WAFW source — the engine stamps the org. */
const ORG_ID_STAMP = { kind: "org_id", targetColumn: "org_id" } as const;

const PROFILES: TableMapping = {
  sourceTable: "profiles",
  targetTable: "profiles",
  enabled: true,
  // The source `profiles.id` is the WAFW auth user id. Provision/link a target auth user per member
  // and key the profile on the resolved id (see the plan header).
  idStrategy: { kind: "auth_provisioned", column: "id" },
  columns: [ORG_ID_STAMP],
  fkRemaps: [
    {
      sourceColumn: "referred_by_user_id",
      targetColumn: "referred_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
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
      sourceColumn: "user_id",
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
      sourceColumn: "user_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "skip_row",
    },
    {
      sourceColumn: "referred_by_user_id",
      targetColumn: "referred_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
    {
      sourceColumn: "reviewed_by_user_id",
      targetColumn: "reviewed_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
    {
      sourceColumn: "decision_made_by_user_id",
      targetColumn: "decision_made_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
    {
      sourceColumn: "assigned_interviewer_id",
      targetColumn: "assigned_interviewer_id",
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
      sourceColumn: "user_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
  ],
};

const DUES_PAYMENTS: TableMapping = {
  sourceTable: "dues_payments", // renamed from payment_line_items in the live Waffles source already
  targetTable: "dues_payments",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [ORG_ID_STAMP],
  fkRemaps: [
    {
      sourceColumn: "user_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
    {
      sourceColumn: "paid_by_user_id",
      targetColumn: "paid_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
    // payment_id is a FK to payments(id); payments gets a fresh PK, so the source value must resolve
    // through the payments id-map or the FK fails.
    {
      sourceColumn: "payment_id",
      targetColumn: "payment_id",
      resolveVia: "table_id",
      mapKey: "payments",
      onUnresolved: "skip_row",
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
      sourceColumn: "owner_user_id",
      targetColumn: "owner_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "skip_row",
    },
    // rv_dues_payer_user_id is nullable — set_null is fine.
    {
      sourceColumn: "rv_dues_payer_user_id",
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
      sourceColumn: "user_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "skip_row",
    },
    // shelter_id is a FK to shelters(id); shelters gets a fresh PK, so resolve through the shelters
    // id-map (a NOT NULL FK — skip the row if the shelter wasn't imported).
    {
      sourceColumn: "shelter_id",
      targetColumn: "shelter_id",
      resolveVia: "table_id",
      mapKey: "shelters",
      onUnresolved: "skip_row",
    },
  ],
};

const FEE_TIERS: TableMapping = {
  sourceTable: "fee_tiers",
  targetTable: "fee_tiers",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [ORG_ID_STAMP],
  // name / display_name / amount / year auto-copy; the target's guideline / description /
  // eligibility_rules are nullable and left unset.
  fkRemaps: [],
};

const FEE_ASSIGNMENTS: TableMapping = {
  sourceTable: "fee_assignments",
  targetTable: "fee_assignments",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [ORG_ID_STAMP],
  fkRemaps: [
    // user_id / fee_tier_id are NOT NULL — skip a row whose member or tier didn't import.
    {
      sourceColumn: "user_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "skip_row",
    },
    {
      sourceColumn: "fee_tier_id",
      targetColumn: "fee_tier_id",
      resolveVia: "table_id",
      mapKey: "fee_tiers",
      onUnresolved: "skip_row",
    },
    // assigned_by is nullable.
    {
      sourceColumn: "assigned_by",
      targetColumn: "assigned_by",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
  ],
};

const GIVEBUTTER_WIDGETS: TableMapping = {
  sourceTable: "givebutter_widgets",
  targetTable: "givebutter_widgets",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [ORG_ID_STAMP],
  fkRemaps: [],
};

const IMPORTANT_DATES: TableMapping = {
  sourceTable: "important_dates",
  targetTable: "important_dates",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [ORG_ID_STAMP],
  // title / description / date / category / year / is_visible / notify_days_before / slug / … all copy.
  fkRemaps: [],
};

/** The seeded WAFW default mapping plan, reconciled to the live (post-port) Waffles source. */
export const WAFW_DEFAULT_PLAN: MappingPlan = {
  version: 1,
  sourceProfile: "wafw",
  unmappedSourcePolicy: "warn",
  tables: [
    PROFILES,
    MEMBER_CAMP_YEARS,
    APPLICATIONS,
    PAYMENTS,
    DUES_PAYMENTS,
    SHELTERS,
    SHELTER_ASSIGNMENTS,
    FEE_TIERS,
    FEE_ASSIGNMENTS,
    GIVEBUTTER_WIDGETS,
    IMPORTANT_DATES,
  ],
};
