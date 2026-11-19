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
 *   - no discount tables exist in the source (the discount feature is PlayaOS-only); a scholarship's
 *     Givebutter code lives on the scholarship row, so the plan synthesizes its `discount_codes` row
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
  columns: [
    ORG_ID_STAMP,
    // A bearer credential: PlayaOS keeps it off `profiles` (see PROFILE_CALENDAR_FEED_TOKENS).
    { kind: "drop", sourceColumn: "calendar_feed_token", reason: "moved to profile_calendar_feed_tokens" },
  ],
  fkRemaps: [
    {
      sourceColumn: "referred_by_user_id",
      targetColumn: "referred_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
  ],
};

/**
 * Interviewer calendar feed tokens. Waffles keeps the token on `profiles`; PlayaOS keeps it in the
 * deny-all `profile_calendar_feed_tokens` table so no camp member can read another's feed credential.
 * Copying it keeps existing subscribed feed URLs resolving after cutover. The `wafw_calendar_feed_token`
 * transform skips profiles without a token and dedupes on the UNIQUE token; the row is keyed on the
 * resolved profile (its own id-map key, so it never collides with the profiles map).
 */
const PROFILE_CALENDAR_FEED_TOKENS: TableMapping = {
  sourceTable: "profiles",
  targetTable: "profile_calendar_feed_tokens",
  enabled: true,
  idStrategy: { kind: "auto" },
  idMapKey: "profiles:calendar_feed_tokens",
  rowTransform: "wafw_calendar_feed_token",
  // Every other profile column belongs to the profiles mapping, not this one.
  unmappedSourcePolicy: "drop",
  columns: [
    ORG_ID_STAMP,
    { kind: "rename", sourceColumn: "calendar_feed_token", targetColumn: "token" },
    // The token row gets its own timestamps rather than the profile's.
    { kind: "drop", sourceColumn: "created_at" },
    { kind: "drop", sourceColumn: "updated_at" },
  ],
  fkRemaps: [
    { sourceColumn: "id", targetColumn: "profile_id", resolveVia: "member_id_to_profile_id", onUnresolved: "skip_row" },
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
  // The source has no fee_tier_id (apps/wafflecamp/src/types/database.ts), so a dues line's tier is
  // left unset; another source with one must remap it through fee_tiers (#2512, owned references).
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
  rowTransform: "wafw_shelter_assignment",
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

/** Pending payer requests have no shelter yet and must not enter the assignment table.
 * The source has no year: the operator must add an explicit camp-year mapping before execution.
 */
const SHELTER_PAYER_REQUESTS: TableMapping = {
  sourceTable: "shelter_assignments",
  targetTable: "shelter_payer_requests",
  enabled: true,
  idStrategy: { kind: "auto" },
  idMapKey: "shelter_assignments:payer_requests",
  rowTransform: "wafw_shelter_payer_request",
  columns: [ORG_ID_STAMP],
  fkRemaps: [
    {
      sourceColumn: "user_id",
      targetColumn: "requester_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "fail",
    },
    {
      sourceColumn: "requested_payer_user_id",
      targetColumn: "payer_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "fail",
    },
  ],
};

const FEE_TIERS: TableMapping = {
  sourceTable: "fee_tiers",
  targetTable: "fee_tiers",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [
    ORG_ID_STAMP,
    // Waffles names its base tier `base`; PlayaOS's canonical base-dues tier is `base_dues` (the
    // Givebutter gate, catalog active tier and scholarship provider writes all key on it). Other names
    // pass through unchanged.
    { kind: "value_map", sourceColumn: "name", targetColumn: "name", map: { base: "base_dues" } },
  ],
  // display_name / amount / year auto-copy; the target's guideline / description /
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

/**
 * The active Givebutter base-dues selection → the target base_dues tier's provider mapping. The target
 * tier is resolved at run time through the fee_tiers id-map from the source base tier of `campYear`,
 * which the operator must set in the map-fields step (validation blocks until then). Other provider
 * selections are reported as run warnings, not imported.
 */
const BASE_DUES_PROVIDER: TableMapping = {
  sourceTable: "givebutter_active_tier",
  targetTable: "givebutter_tier_mappings",
  enabled: true,
  idStrategy: { kind: "auto" },
  rowTransform: "wafw_base_dues_provider",
  columns: [ORG_ID_STAMP, { kind: "drop", sourceColumn: "tier" }],
  fkRemaps: [],
};

const IMPORTANT_DATES: TableMapping = {
  sourceTable: "important_dates",
  targetTable: "important_dates",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [
    ORG_ID_STAMP,
    { kind: "copy", sourceColumn: "slug", targetColumn: "slug" },
    { kind: "copy", sourceColumn: "is_system", targetColumn: "is_system" },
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

const PERSONAL_PACKING_ITEMS: TableMapping = {
  sourceTable: "member_custom_packing_items",
  targetTable: "personal_items",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [],
  fkRemaps: [],
};
const MEMBER_PACKING_STATUS: TableMapping = {
  sourceTable: "member_packing_items",
  targetTable: "packing_item_status",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [],
  fkRemaps: [],
};
const CUSTOM_PACKING_STATUS: TableMapping = {
  sourceTable: "member_custom_packing_items",
  targetTable: "packing_item_status",
  enabled: true,
  idMapKey: "member_custom_packing_items:status",
  idStrategy: { kind: "auto" },
  columns: [],
  fkRemaps: [],
};

/** Account-owned packing imports deliberately have no org stamp or source ownership copy. */
const PACK_BINS: TableMapping = {
  sourceTable: "pack_bins",
  targetTable: "containers",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [
    { kind: "copy", sourceColumn: "name", targetColumn: "name" },
    { kind: "constant", targetColumn: "type", value: "other" },
    ...["year", "transport_type", "sort_order", "user_id"].map((sourceColumn) => ({
      kind: "drop" as const,
      sourceColumn,
      reason: "ADR-103 account-global containers",
    })),
  ],
  fkRemaps: [],
};
const PACK_BIN_ITEMS: TableMapping = {
  sourceTable: "pack_bin_items",
  targetTable: "packing_item_placements",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [
    { kind: "copy", sourceColumn: "year", targetColumn: "year" },
    ...["bin_id", "item_id", "custom_item_id"].map((sourceColumn) => ({ kind: "drop" as const, sourceColumn })),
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
const DOCUMENTS: TableMapping = {
  ...same("documents", [], [{ kind: "rename", sourceColumn: "html_content", targetColumn: "content" }]),
  rowTransform: "wafw_document_content",
};
const DOCUMENT_SIGNATURES = same(
  "document_signatures",
  [
    ref("document_id", "documents"),
    // A signature is anchored by its signer (CHECK: user_id OR application_id NOT NULL); the source has
    // no application_id, so user_id must stay non-null — skip a signature whose member can't be resolved
    // rather than null the anchor (which the CHECK would reject).
    member("user_id", "skip_row"),
  ],
  [
    { kind: "rename", sourceColumn: "signed_content_snapshot", targetColumn: "signed_content" },
    { kind: "rename", sourceColumn: "legal_name", targetColumn: "signer_name" },
  ],
);
const SHIFT_TYPES = same("shift_types");
const SHIFTS = same("shifts", [ref("shift_type_id", "shift_types")]);
const SHIFT_SIGNUPS = same("shift_signups", [
  ref("shift_id", "shifts"),
  member("user_id", "skip_row"),
  member("signed_up_by_user_id"),
]);
const INTERVIEWERS = same("interviewers", [member("user_id", "skip_row")]);
const INTERVIEWER_AVAILABILITY = same("interviewer_availability", [ref("interviewer_id", "interviewers")]);
// Date-specific blocks / extra hours layered over the weekly availability (NOT NULL interviewer FK).
const AVAILABILITY_OVERRIDES = same("availability_overrides", [ref("interviewer_id", "interviewers")]);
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
/** Waffles scholarship columns that move onto the synthesized discount code (PlayaOS keeps them there). */
const SCHOLARSHIP_PROVIDER_COLUMNS = [
  "givebutter_discount_code_id",
  "givebutter_active",
  "givebutter_used",
  "givebutter_last_synced_at",
];

/**
 * One `discount_codes` row per migrated scholarship: a one-use, fixed, base-dues-scoped code carrying the
 * Givebutter code id, the base-dues campaign, and the last synced active/used state (see the
 * `wafw_scholarship_discount_code` transform). Its own id-map key lets the scholarship link to it.
 */
const SCHOLARSHIP_DISCOUNT_CODES: TableMapping = {
  sourceTable: "scholarships",
  targetTable: "discount_codes",
  enabled: true,
  idStrategy: { kind: "auto" },
  idMapKey: "scholarships:discount_codes",
  rowTransform: "wafw_scholarship_discount_code",
  columns: [
    ORG_ID_STAMP,
    { kind: "rename", sourceColumn: "promo_code", targetColumn: "code" },
    { kind: "rename", sourceColumn: "discount_amount", targetColumn: "discount_value" },
    { kind: "constant", targetColumn: "discount_type", value: "fixed" },
    { kind: "constant", targetColumn: "description", value: "Scholarship discount" },
    // givebutter_discount_code_id auto-copies (stringified by the transform); the synced active/used
    // state becomes is_active / current_uses.
    ...[
      "user_id",
      "reason",
      "status",
      "used_at",
      "givebutter_active",
      "givebutter_used",
      "givebutter_last_synced_at",
    ].map((sourceColumn) => ({
      kind: "drop" as const,
      sourceColumn,
      reason: "kept on the scholarship row or folded into the code's active/use state",
    })),
  ],
  fkRemaps: [],
};

const SCHOLARSHIPS = same(
  "scholarships",
  [
    member("user_id", "skip_row"),
    // Link to the code synthesized from this same source scholarship (keyed by the scholarship id).
    {
      sourceColumn: "id",
      targetColumn: "discount_code_id",
      resolveVia: "table_id",
      mapKey: "scholarships:discount_codes",
      onUnresolved: "set_null",
    },
  ],
  SCHOLARSHIP_PROVIDER_COLUMNS.map((sourceColumn) => ({
    kind: "drop" as const,
    sourceColumn,
    reason: "carried on the synthesized discount_codes row",
  })),
);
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
/**
 * Provider refund inbox. Givebutter ids are bigint in Waffles and text in PlayaOS (the
 * `wafw_refund_event` transform stringifies them and drops duplicate refund ids). An unlinked refund
 * keeps a null payment so admins can still link it.
 */
const REFUND_EVENTS: TableMapping = {
  ...same("refund_events", [ref("payment_id", "payments", "set_null"), member("linked_by")]),
  rowTransform: "wafw_refund_event",
};
const EMAIL_BROADCASTS = same("email_broadcasts", [member("sent_by")]);
/**
 * `email_retries` is the only retry system in PlayaOS (PLA-801), so a migrated log must never be picked
 * up as retryable: a failed or still-queued Waffles send imports in a terminal legacy status (the row and
 * its error stay as evidence) instead of `failed` / `queued`, which would double-send on retry.
 */
const EMAIL_LOGS = same(
  "email_logs",
  [member("user_id"), ref("broadcast_id", "email_broadcasts", "set_null")],
  [
    {
      kind: "value_map",
      sourceColumn: "status",
      targetColumn: "status",
      map: { failed: "legacy_failed", queued: "legacy_unsent", retrying: "legacy_unsent" },
    },
  ],
);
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
const APP_CONFIG: TableMapping = {
  ...same(
    "app_config",
    [],
    [
      ...["camp_name", "legal_entity", "logo_path", "address_lines", "contract_footer_text"].map((sourceColumn) => ({
        kind: "drop" as const,
        sourceColumn,
      })),
    ],
  ),
  rowTransform: "wafw_contract_template",
};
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
    PROFILE_CALENDAR_FEED_TOKENS,
    MEMBER_CAMP_YEARS,
    APPLICATIONS,
    PAYMENTS,
    DUES_PAYMENTS,
    SHELTERS,
    SHELTER_ASSIGNMENTS,
    SHELTER_PAYER_REQUESTS,
    FEE_TIERS,
    FEE_ASSIGNMENTS,
    GIVEBUTTER_WIDGETS,
    BASE_DUES_PROVIDER,
    IMPORTANT_DATES,
    PACKING_LIST_CATEGORIES,
    PACKING_LIST_ITEMS,
    PERSONAL_PACKING_ITEMS,
    MEMBER_PACKING_STATUS,
    CUSTOM_PACKING_STATUS,
    PACK_BINS,
    PACK_BIN_ITEMS,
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
    AVAILABILITY_OVERRIDES,
    BOOKING_LINKS,
    INTERVIEW_BOOKINGS,
    MEETINGS,
    MEETING_DATE_OPTIONS,
    MEETING_RSVPS,
    SCHOLARSHIP_DISCOUNT_CODES,
    SCHOLARSHIPS,
    REFUND_EVENTS,
    PLAYA_RESOURCES,
    SAP_ALLOCATIONS,
    SAP_ASSIGNMENTS,
    SAP_DAY_ALLOCATIONS,
    BIKE_TYPES,
    BIKE_INVENTORY,
    BIKE_RENTALS,
    EMAIL_BROADCASTS,
    EMAIL_BROADCAST_RECIPIENTS,
    EMAIL_LOGS,
    DEVICE_TOKENS,
    DISMISSED_DUPLICATES,
    APP_CONFIG,
    APPLICATION_AUDIT_LOGS,
  ],
};
