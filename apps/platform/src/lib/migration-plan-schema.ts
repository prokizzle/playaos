/**
 * Zod schema for the {@link MappingPlan} the execute route accepts in its request body (PLA-838 /
 * 207c). The plan is produced by the map-fields step, but it round-trips through the client as
 * wizard state, so the route validates it before handing it to the runner rather than trusting the
 * shape. Mirrors `migration-mapping-types.ts`; a compile-time check in the test keeps them in sync.
 */

import { z } from "zod/v4";

import type { MappingPlan, TargetTableName } from "./migration-mapping-types";

export const targetTableNameSchema = z.enum([
  "profiles",
  "profile_calendar_feed_tokens",
  "applications",
  "member_camp_years",
  "payments",
  "dues_payments",
  "shelters",
  "shelter_assignments",
  "shelter_payer_requests",
  "fee_tiers",
  "fee_assignments",
  "givebutter_widgets",
  "givebutter_tier_mappings",
  "important_dates",
  "packing_list_categories",
  "packing_list_items",
  "containers",
  "packing_item_placements",
  "personal_items",
  "packing_item_status",
  "checklist_categories",
  "checklist_items",
  "member_tags",
  "member_tag_assignments",
  "documents",
  "document_signatures",
  "shift_types",
  "shifts",
  "shift_signups",
  "interviewers",
  "interviewer_availability",
  "availability_overrides",
  "booking_links",
  "interview_bookings",
  "meetings",
  "meeting_date_options",
  "meeting_rsvps",
  "discount_codes",
  "scholarships",
  "refund_events",
  "playa_resources",
  "sap_allocations",
  "sap_assignments",
  "sap_day_allocations",
  "bike_types",
  "bike_inventory",
  "bike_rentals",
  "email_broadcasts",
  "email_broadcast_recipients",
  "email_logs",
  "device_tokens",
  "dismissed_duplicates",
  "app_config",
  "application_audit_logs",
  "discounts_applied",
]);

const unmappedSourcePolicySchema = z.enum(["drop", "warn", "fail"]);

const columnMappingSchema = z.union([
  z.object({ kind: z.literal("rename"), sourceColumn: z.string(), targetColumn: z.string() }),
  z.object({ kind: z.literal("copy"), sourceColumn: z.string(), targetColumn: z.string() }),
  z.object({
    kind: z.literal("split"),
    sourceColumn: z.string(),
    transform: z.literal("split_name_on_first_space"),
    targetColumns: z.tuple([z.string(), z.string()]),
  }),
  z.object({
    kind: z.literal("split"),
    sourceColumn: z.string(),
    transform: z.literal("parse_emergency_contact"),
    targetColumns: z.tuple([z.string(), z.string(), z.string()]),
  }),
  z.object({ kind: z.literal("constant"), targetColumn: z.string(), value: z.string() }),
  z.object({
    kind: z.literal("generated"),
    targetColumn: z.string(),
    generator: z.enum(["referral_code", "new_uuid"]),
  }),
  z.object({ kind: z.literal("org_id"), targetColumn: z.string() }),
  z.object({
    kind: z.literal("value_map"),
    sourceColumn: z.string(),
    targetColumn: z.string(),
    map: z.record(z.string(), z.string()),
    fallback: z.string().optional(),
  }),
  z.object({ kind: z.literal("drop"), sourceColumn: z.string(), reason: z.string().optional() }),
]);

const fkRemapSchema = z.object({
  sourceColumn: z.string(),
  targetColumn: z.string(),
  resolveVia: z.enum(["member_id_to_profile_id", "table_id"]),
  // Required for `table_id` (validated at run time); the source table whose id-map to resolve through.
  mapKey: z.string().optional(),
  onUnresolved: z.enum(["set_null", "skip_row", "fail"]),
});

const fanoutMappingSchema = z.object({
  sourceColumn: z.string(),
  targetTable: targetTableNameSchema,
  whenNull: z.literal("skip"),
  parentUserIdColumn: z.string(),
  yearColumn: z.string(),
  yearFrom: z.literal("year_joined_or_created_at"),
  columns: z.array(columnMappingSchema),
});

const idStrategySchema = z.union([
  z.object({ kind: z.literal("source_column"), column: z.string() }),
  z.object({ kind: z.literal("remap_table") }),
  z.object({ kind: z.literal("auto") }),
  z.object({ kind: z.literal("auth_provisioned"), column: z.string() }),
]);

const tableMappingSchema = z.object({
  sourceTable: z.string(),
  targetTable: targetTableNameSchema,
  enabled: z.boolean(),
  idStrategy: idStrategySchema,
  idMapKey: z.string().min(1).optional(),
  rowTransform: z
    .enum([
      "wafw_shelter_assignment",
      "wafw_shelter_payer_request",
      "wafw_document_content",
      "wafw_contract_template",
      "wafw_base_dues_provider",
      "wafw_scholarship_discount_code",
      "wafw_refund_event",
      "wafw_calendar_feed_token",
    ])
    .optional(),
  campYear: z.number().int().min(2000).max(2100).optional(),
  columns: z.array(columnMappingSchema),
  fkRemaps: z.array(fkRemapSchema),
  fanouts: z.array(fanoutMappingSchema).optional(),
  unmappedSourcePolicy: unmappedSourcePolicySchema.optional(),
});

export const migrationPlanSchema = z.object({
  version: z.literal(1),
  sourceProfile: z.enum(["wafw", "custom"]),
  unmappedSourcePolicy: unmappedSourcePolicySchema,
  tables: z.array(tableMappingSchema),
});

export type ParsedMigrationPlan = z.infer<typeof migrationPlanSchema>;
export type ParsedTargetTableName = z.infer<typeof targetTableNameSchema>;

// Compile-time guards that the schema stays in sync with the source-of-truth types, checked in BOTH
// directions so neither a stricter schema nor a stricter type can drift silently: a parsed plan must
// be usable wherever a MappingPlan is expected, AND every valid MappingPlan must satisfy the schema's
// inferred type (so a new union member added to the type without the schema fails to compile).
const _planAssignable = (p: ParsedMigrationPlan): MappingPlan => p;
const _planParsable = (p: MappingPlan): ParsedMigrationPlan => p;
const _tableAssignable = (t: ParsedTargetTableName): TargetTableName => t;
const _tableParsable = (t: TargetTableName): ParsedTargetTableName => t;
void _planAssignable;
void _planParsable;
void _tableAssignable;
void _tableParsable;
