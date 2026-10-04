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

import type { ColumnMapping, FkRemap, MappingPlan, TableMapping, TargetTableName } from "./migration-mapping-types";

/** org_id is NOT NULL on every tenant table and has no WAFW source — the engine stamps the org. */
const ORG_ID_STAMP = { kind: "org_id", targetColumn: "org_id" } as const;

/**
 * A same-name, org-stamped table with `auto` PKs and the given FK remaps — the shape of almost every
 * bucket-A camp table (the source and target column names agree, so the rest auto-copies).
 */
function same(name: TargetTableName, fkRemaps: FkRemap[] = [], columns: ColumnMapping[] = []): TableMapping {
  return {
    sourceTable: name,
    targetTable: name,
    enabled: true,
    idStrategy: { kind: "auto" },
    columns: [ORG_ID_STAMP, ...columns],
    fkRemaps,
  };
}

/** A member (profile) FK remap: source value resolves through the member map. */
const member = (column: string, onUnresolved: FkRemap["onUnresolved"] = "set_null"): FkRemap => ({
  sourceColumn: column,
  targetColumn: column,
  resolveVia: "member_id_to_profile_id",
  onUnresolved,
});

/** A cross-table FK remap: source value resolves through the referenced table's id-map. */
const ref = (column: string, mapKey: TargetTableName, onUnresolved: FkRemap["onUnresolved"] = "skip_row"): FkRemap => ({
  sourceColumn: column,
  targetColumn: column,
  resolveVia: "table_id",
  mapKey,
  onUnresolved,
});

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
  columns: [
    ORG_ID_STAMP,
    // title / description / date / year / is_visible / notify_days_before / end_date all copy. The
    // target CHECK allows dues|documents|tickets|event|other|system; Waffles also used meeting/burn.
    {
      kind: "value_map",
      sourceColumn: "category",
      targetColumn: "category",
      // Identity-map the target's own values so a valid source value is never lossily folded.
      map: {
        dues: "dues",
        documents: "documents",
        tickets: "tickets",
        event: "event",
        other: "other",
        system: "system",
        meeting: "event",
        burn: "other",
      },
      fallback: "other",
    },
  ],
  fkRemaps: [],
};

// ── Bucket A: camp content / ops ──

const PACKING_LIST_CATEGORIES = same("packing_list_categories");
const PACKING_LIST_ITEMS = same("packing_list_items", [ref("category_id", "packing_list_categories")]);
const CHECKLIST_CATEGORIES = same("checklist_categories");
const CHECKLIST_ITEMS = same("checklist_items", [ref("category_id", "checklist_categories")]);
const MEMBER_TAGS = same("member_tags");
const MEMBER_TAG_ASSIGNMENTS = same("member_tag_assignments", [
  member("user_id", "skip_row"),
  ref("tag_id", "member_tags"),
  member("assigned_by"),
]);
const DOCUMENTS = same("documents");
const DOCUMENT_SIGNATURES = same("document_signatures", [
  ref("document_id", "documents"),
  // A signature is anchored by its signer (CHECK: user_id OR application_id NOT NULL); the source has
  // no application_id, so user_id must stay non-null — skip a signature whose member can't be resolved
  // rather than null the anchor (which the CHECK would reject).
  member("user_id", "skip_row"),
]);
const SHIFT_TYPES = same("shift_types");
const SHIFTS = same("shifts", [ref("shift_type_id", "shift_types")]);
const SHIFT_SIGNUPS = same("shift_signups", [
  ref("shift_id", "shifts"),
  member("user_id", "skip_row"),
  member("signed_up_by_user_id"),
]);
const INTERVIEWERS = same("interviewers", [member("user_id", "skip_row")]);
const INTERVIEWER_AVAILABILITY = same("interviewer_availability", [ref("interviewer_id", "interviewers")]);
const BOOKING_LINKS = same("booking_links");
const INTERVIEW_BOOKINGS = same("interview_bookings", [
  ref("booking_link_id", "booking_links"),
  ref("application_id", "applications"),
  ref("interviewer_id", "interviewers"),
]);
const MEETINGS = same("meetings", [member("created_by")]);
const MEETING_DATE_OPTIONS = same("meeting_date_options", [ref("meeting_id", "meetings")]);
const MEETING_RSVPS = same("meeting_rsvps", [
  ref("meeting_id", "meetings"),
  ref("date_option_id", "meeting_date_options"),
  member("user_id", "skip_row"),
]);
const SCHOLARSHIPS = same("scholarships", [member("user_id", "skip_row")]);
const PLAYA_RESOURCES = same("playa_resources");
const SAP_ALLOCATIONS = same("sap_allocations");
const SAP_ASSIGNMENTS = same("sap_assignments", [member("user_id", "skip_row")]);
const SAP_DAY_ALLOCATIONS = same("sap_day_allocations");
const BIKE_TYPES = same("bike_types");
const BIKE_INVENTORY = same("bike_inventory", [
  ref("type_id", "bike_types"),
  member("current_renter_id"),
  member("owner_id"),
]);
const BIKE_RENTALS = same("bike_rentals", [
  member("member_id", "skip_row"),
  ref("type_id", "bike_types"),
  ref("bike_id", "bike_inventory", "set_null"),
  ref("waiver_document_id", "documents", "set_null"),
  member("checked_out_by"),
  member("returned_to"),
]);
const EMAIL_BROADCASTS = same("email_broadcasts", [member("sent_by")]);
const EMAIL_BROADCAST_RECIPIENTS = same("email_broadcast_recipients", [
  ref("broadcast_id", "email_broadcasts"),
  member("user_id", "skip_row"),
]);
const DEVICE_TOKENS = same("device_tokens", [member("user_id", "skip_row")]);
const DISMISSED_DUPLICATES = same("dismissed_duplicates", [
  member("profile_id_a", "skip_row"),
  member("profile_id_b", "skip_row"),
  member("dismissed_by"),
]);
const APP_CONFIG = same("app_config");
const APPLICATION_AUDIT_LOGS = same(
  "application_audit_logs",
  [ref("application_id", "applications"), member("actor_user_id")],
  [
    // The target CHECK allows only 7 action values; Waffles also logged lifecycle events
    // (application_started, interviewer_assigned, interview_*), which fold to status_changed.
    {
      kind: "value_map",
      sourceColumn: "action",
      targetColumn: "action",
      map: {
        status_changed: "status_changed",
        note_added: "note_added",
        message_sent: "message_sent",
        message_received: "message_received",
        approved: "approved",
        rejected: "rejected",
        interview_invite_sent: "interview_invite_sent",
      },
      fallback: "status_changed",
    },
  ],
);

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
    PACKING_LIST_CATEGORIES,
    PACKING_LIST_ITEMS,
    CHECKLIST_CATEGORIES,
    CHECKLIST_ITEMS,
    MEMBER_TAGS,
    MEMBER_TAG_ASSIGNMENTS,
    DOCUMENTS,
    DOCUMENT_SIGNATURES,
    SHIFT_TYPES,
    SHIFTS,
    SHIFT_SIGNUPS,
    INTERVIEWERS,
    INTERVIEWER_AVAILABILITY,
    BOOKING_LINKS,
    INTERVIEW_BOOKINGS,
    MEETINGS,
    MEETING_DATE_OPTIONS,
    MEETING_RSVPS,
    SCHOLARSHIPS,
    PLAYA_RESOURCES,
    SAP_ALLOCATIONS,
    SAP_ASSIGNMENTS,
    SAP_DAY_ALLOCATIONS,
    BIKE_TYPES,
    BIKE_INVENTORY,
    BIKE_RENTALS,
    EMAIL_BROADCASTS,
    EMAIL_BROADCAST_RECIPIENTS,
    DEVICE_TOKENS,
    DISMISSED_DUPLICATES,
    APP_CONFIG,
    APPLICATION_AUDIT_LOGS,
  ],
};
