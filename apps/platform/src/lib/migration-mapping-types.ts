/**
 * Typed config for the migration wizard's source→target field mapping (PLA-829 / PLA-831).
 * Framework-agnostic (no `"use server"` / `"use client"`) so the server action, the map-fields
 * client panel, the validator, and the execute engine can all import it.
 *
 * Design: docs/superpowers/specs/2026-06-23-migration-field-mapping-design.md
 */

/** Target tables the v1 migration writes into (7 core membership tables + 2 fan-out targets). */
export type TargetTableName =
  | "profiles"
  | "profile_calendar_feed_tokens"
  | "applications"
  | "member_camp_years"
  | "payments"
  | "dues_payments"
  | "shelters"
  | "shelter_assignments"
  | "shelter_payer_requests"
  | "fee_tiers"
  | "fee_assignments"
  | "givebutter_widgets"
  | "givebutter_tier_mappings"
  | "important_dates"
  | "packing_list_categories"
  | "packing_list_items"
  | "containers"
  | "packing_item_placements"
  | "personal_items"
  | "packing_item_status"
  | "checklist_categories"
  | "checklist_items"
  | "member_tags"
  | "member_tag_assignments"
  | "documents"
  | "document_signatures"
  | "shift_types"
  | "shifts"
  | "shift_signups"
  | "interviewers"
  | "interviewer_availability"
  | "availability_overrides"
  | "booking_links"
  | "interview_bookings"
  | "meetings"
  | "meeting_date_options"
  | "meeting_rsvps"
  | "discount_codes"
  | "scholarships"
  | "refund_events"
  | "playa_resources"
  | "sap_allocations"
  | "sap_assignments"
  | "sap_day_allocations"
  | "bike_types"
  | "bike_inventory"
  | "bike_rentals"
  | "email_broadcasts"
  | "email_broadcast_recipients"
  | "email_logs"
  | "device_tokens"
  | "dismissed_duplicates"
  | "app_config"
  | "application_audit_logs"
  | "discounts_applied";

/** Named 1→N split transforms (not free-form expressions — keeps each unit-testable). */
export type SplitTransformId = "split_name_on_first_space" | "parse_emergency_contact";

/** Named value generators for target columns with no source. */
export type GeneratorId = "referral_code" | "new_uuid";

/**
 * A single source column's destiny within one table mapping. `split` arity is pinned per
 * transform (a name split yields exactly 2 columns, an emergency-contact split exactly 3), and
 * `org_id` is its own variant — the engine stamps the bound target org id, so `org_id` (NOT NULL
 * on every tenant table, no WAFW source) is satisfied explicitly without a magic constant value.
 */
export type ColumnMapping =
  | { kind: "rename"; sourceColumn: string; targetColumn: string }
  | { kind: "copy"; sourceColumn: string; targetColumn: string }
  | { kind: "split"; sourceColumn: string; transform: "split_name_on_first_space"; targetColumns: [string, string] }
  | {
      kind: "split";
      sourceColumn: string;
      transform: "parse_emergency_contact";
      targetColumns: [string, string, string];
    }
  | { kind: "constant"; targetColumn: string; value: string }
  | { kind: "generated"; targetColumn: string; generator: GeneratorId }
  | { kind: "org_id"; targetColumn: string }
  /**
   * Map a source column's discrete values onto a target's allowed set (e.g. a CHECK-constrained
   * enum). `map` translates known source values; `fallback` is used for any unmapped non-null value
   * (a source null stays null). Without a `fallback`, an unmapped value passes through unchanged — use
   * that to rename a few legacy values (e.g. fee tier `base` → `base_dues`) without folding the rest.
   * Use this instead of a bare copy when the source has values the target rejects.
   */
  | { kind: "value_map"; sourceColumn: string; targetColumn: string; map: Record<string, string>; fallback?: string }
  | { kind: "drop"; sourceColumn: string; reason?: string };

/**
 * How an FK value is remapped to its PlayaOS target id.
 *
 * - `member_id_to_profile_id` — through the member map (source member/profile id → resolved
 *   `profiles.id`), the map-users output.
 * - `table_id` — through another migrated table's id-map (source id → its inserted target id), for an
 *   FK to a table whose own PK is not preserved. `mapKey` names the source table whose id-map to use
 *   (e.g. `payments` for `dues_payments.payment_id`, `shelters` for `shelter_assignments.shelter_id`).
 */
export type FkResolveVia = "member_id_to_profile_id" | "table_id";

/** Resolve a source FK column to the target row's id. */
export interface FkRemap {
  /** Source column, e.g. `member_id`, `owner_member_id`, `referred_by_member_id`, `payment_id`. */
  sourceColumn: string;
  /** PlayaOS target column, e.g. `user_id`, `owner_user_id`, `referred_by_user_id`, `payment_id`. */
  targetColumn: string;
  resolveVia: FkResolveVia;
  /** Required when `resolveVia` is `table_id`: the id-map key (source table name) to resolve through. */
  mapKey?: string;
  onUnresolved: "set_null" | "skip_row" | "fail";
}

/**
 * Fan-out: a column on the source row becomes a row in a *different* target table (e.g.
 * `members.fee_tier_id` → a `fee_assignments` row). The engine fills the row's `user_id` from
 * the parent member's resolved profile and `year` from `yearFrom`; `columns` populate the rest.
 */
export interface FanoutMapping {
  sourceColumn: string;
  targetTable: TargetTableName;
  /** No junction row is written when the source value is null. */
  whenNull: "skip";
  /** Target column the engine fills with the parent member's resolved profile id. */
  parentUserIdColumn: string;
  /** Target column the engine fills from {@link FanoutMapping.yearFrom}. */
  yearColumn: string;
  /** COALESCE(year_joined, EXTRACT(YEAR FROM created_at)). */
  yearFrom: "year_joined_or_created_at";
  /** Maps populating the remaining junction-row columns (e.g. the fee_tier_id copy + org_id). */
  columns: ColumnMapping[];
}

export type UnmappedSourcePolicy = "drop" | "warn" | "fail";

/**
 * How a target row's `id` is chosen.
 *
 * - `source_column` — copy the named source column verbatim (the pre-port WAFW `members.auth_user_id`).
 * - `remap_table` — fresh uuid + an id-remap record.
 * - `auto` — a fresh uuid (child PKs).
 * - `auth_provisioned` — **member source only.** The execute engine provisions or links a Supabase
 *   auth user in the target project for every member (`column` names the source column holding the
 *   desired auth id; its value is preserved when free, otherwise the existing user is linked by
 *   email) and uses the RESOLVED auth id as `profiles.id`. This is what makes a fresh-target cutover
 *   correct: `profiles.id = supabase_user_id = target auth id`, and every child `*_user_id` remaps to
 *   it (PLA-829 follow-up).
 */
export type IdStrategy =
  | { kind: "source_column"; column: string }
  | { kind: "remap_table" }
  | { kind: "auto" }
  | { kind: "auth_provisioned"; column: string };

/** One source table → one target table. */
export interface TableMapping {
  /** WAFW source table name (best-guess in the seeded default; operator-overridable). */
  sourceTable: string;
  targetTable: TargetTableName;
  /** Operator can skip a whole table. */
  enabled: boolean;
  idStrategy: IdStrategy;
  /** Separate persistent map when one source table feeds multiple targets. */
  idMapKey?: string;
  /** Named, tested source row transforms; never free-form executable configuration. */
  rowTransform?:
    | "wafw_shelter_assignment"
    | "wafw_shelter_payer_request"
    | "wafw_document_content"
    | "wafw_contract_template"
    | "wafw_base_dues_provider"
    | "wafw_scholarship_discount_code"
    | "wafw_refund_event"
    | "wafw_calendar_feed_token";
  /**
   * The source camp year a year-less source table belongs to, chosen by the operator in the map-fields
   * step (`wafw_base_dues_provider`: which source `fee_tiers` base row the active Givebutter selection
   * belongs to). Never inferred from the server clock.
   */
  campYear?: number;
  columns: ColumnMapping[];
  fkRemaps: FkRemap[];
  fanouts?: FanoutMapping[];
  /** Per-table override of the plan default. */
  unmappedSourcePolicy?: UnmappedSourcePolicy;
}

/** The whole mapping config, persisted across wizard steps. */
export interface MappingPlan {
  version: 1;
  sourceProfile: "wafw" | "custom";
  /** Plan-wide default for source columns with no mapping. */
  unmappedSourcePolicy: UnmappedSourcePolicy;
  tables: TableMapping[];
}
