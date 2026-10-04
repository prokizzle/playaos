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
  | "applications"
  | "member_camp_years"
  | "payments"
  | "dues_payments"
  | "shelters"
  | "shelter_assignments"
  | "fee_assignments"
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
  | { kind: "drop"; sourceColumn: string; reason?: string };

/** Resolve a source FK column to a PlayaOS `profiles.id` (the map-users output). */
export interface FkRemap {
  /** WAFW source column, e.g. `member_id`, `owner_member_id`, `referred_by_member_id`. */
  sourceColumn: string;
  /** PlayaOS target column, e.g. `user_id`, `owner_user_id`, `referred_by_user_id`. */
  targetColumn: string;
  /** members.id → members.auth_user_id → profiles.id. */
  resolveVia: "member_id_to_profile_id";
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
