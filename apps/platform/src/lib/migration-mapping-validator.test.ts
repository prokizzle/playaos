// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import { validateMappingPlan } from "./migration-mapping-validator";
import type { SourceTableSchema } from "./migration-types";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

function src(name: string, cols: string[]): SourceTableSchema {
  return { name, columns: cols.map((c) => ({ name: c, type: "text", nullable: true })) };
}

/** A minimal one-table plan for exercising a single rule. */
function planWith(table: Partial<TableMapping> & Pick<TableMapping, "targetTable">): MappingPlan {
  return {
    version: 1,
    sourceProfile: "custom",
    unmappedSourcePolicy: "warn",
    tables: [
      {
        sourceTable: table.sourceTable ?? "src",
        enabled: true,
        idStrategy: { kind: "auto" },
        columns: [],
        fkRemaps: [],
        ...table,
      },
    ],
  };
}

describe("validateMappingPlan — rules", () => {
  it("blocks a table written under another table's default id-map key (#2512, A1)", () => {
    const plan = planWith({
      sourceTable: "bike_types",
      targetTable: "bike_types",
      idMapKey: "scholarships:discount_codes",
      idStrategy: { kind: "source_column", column: "c" },
      columns: [{ kind: "copy", sourceColumn: "name", targetColumn: "name" }],
    });

    const { errors } = validateMappingPlan(plan, [src("bike_types", ["name", "c"])]);

    expect(errors).toContainEqual({
      table: "bike_types",
      message: expect.stringContaining('"scholarships:discount_codes" belongs to discount_codes'),
    });
  });

  it("blocks a givebutter_widgets plan that maps event_id (playa-0i3qp.11.96)", () => {
    const plan = planWith({
      targetTable: "givebutter_widgets",
      columns: [{ kind: "drop", sourceColumn: "event_id" }],
    });

    const { errors } = validateMappingPlan(plan, [src("src", ["event_id"])]);

    expect(errors).toContainEqual({
      table: "givebutter_widgets",
      column: "event_id",
      message: "event_id is set by the importer from the camp year; remove its mapping",
    });
  });

  it("blocks a givebutter_widgets plan that maps the eventId alias (playa-0i3qp.11.96)", () => {
    const plan = planWith({
      targetTable: "givebutter_widgets",
      columns: [{ kind: "constant", targetColumn: "eventId", value: "event-elsewhere" }],
    });

    const { errors } = validateMappingPlan(plan, [src("src", [])]);

    expect(errors).toContainEqual(expect.objectContaining({ table: "givebutter_widgets", column: "event_id" }));
  });

  it("blocks a fan-out into givebutter_widgets (playa-0i3qp.11.96)", () => {
    const plan = planWith({
      targetTable: "member_camp_years",
      fanouts: [
        {
          sourceColumn: "tier",
          targetTable: "givebutter_widgets",
          whenNull: "skip",
          parentUserIdColumn: "org_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [],
        },
      ],
    });

    const { errors } = validateMappingPlan(plan, [src("src", ["tier"])]);

    expect(errors).toContainEqual({
      table: "givebutter_widgets",
      message: "Givebutter widgets cannot be written by a fan-out",
    });
  });

  // Copilot overview on #2512: a fan-out has no FK remap, so it may set no reference it cannot check.
  it("blocks a fan-out that sets a foreign key it cannot remap or check", () => {
    const plan = planWith({
      targetTable: "profiles",
      fanouts: [
        {
          sourceColumn: "code",
          targetTable: "scholarships",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [
            { kind: "org_id", targetColumn: "org_id" },
            { kind: "copy", sourceColumn: "code", targetColumn: "discount_code_id" },
          ],
        },
      ],
    });

    const { errors } = validateMappingPlan(plan, [src("src", ["code"])]);

    expect(errors).toContainEqual({
      table: "scholarships",
      column: "discount_code_id",
      message:
        "discount_code_id references another table, which a fan-out cannot remap; import it as its own table (fan-out)",
    });
    const fanoutColumns = errors.filter((e) => e.table === "scholarships").map((e) => e.column);
    expect(fanoutColumns).not.toContain("user_id");
    expect(fanoutColumns).not.toContain("org_id");
  });

  it("blocks a fan-out that maps the event of a table whose event the importer owns", () => {
    const plan = planWith({
      targetTable: "member_camp_years",
      fanouts: [
        {
          sourceColumn: "tier",
          targetTable: "applications",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [{ kind: "constant", targetColumn: "event_id", value: "event-elsewhere" }],
        },
      ],
    });

    const { errors } = validateMappingPlan(plan, [src("src", ["tier"])]);

    expect(errors).toContainEqual({
      table: "applications",
      column: "event_id",
      message: "event_id is set by the importer from the camp year; remove its mapping (fan-out)",
    });
  });

  it("flags a required target column with no mapping and no same-name source", () => {
    // member_camp_years requires `year` (NOT NULL, no default). No mapping, source lacks it.
    const plan = planWith({
      targetTable: "member_camp_years",
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [
        {
          sourceColumn: "member_id",
          targetColumn: "user_id",
          resolveVia: "member_id_to_profile_id",
          onUnresolved: "skip_row",
        },
      ],
    });
    const { errors } = validateMappingPlan(plan, [src("src", ["member_id"])]);
    expect(errors.some((e) => e.column === "year" && /no mapping/.test(e.message))).toBe(true);
  });

  it("treats a same-name source column as satisfying a required target (auto-copy)", () => {
    const plan = planWith({
      targetTable: "member_camp_years",
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [
        {
          sourceColumn: "member_id",
          targetColumn: "user_id",
          resolveVia: "member_id_to_profile_id",
          onUnresolved: "skip_row",
        },
      ],
    });
    const { errors } = validateMappingPlan(plan, [src("src", ["member_id", "year"])]);
    expect(errors).toEqual([]);
  });

  it("rejects a write to the GENERATED profiles.name column", () => {
    const plan = planWith({
      targetTable: "profiles",
      idStrategy: { kind: "source_column", column: "auth_user_id" },
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "generated", targetColumn: "referral_code", generator: "referral_code" },
        { kind: "copy", sourceColumn: "full_name", targetColumn: "name" },
      ],
    });
    const { errors } = validateMappingPlan(plan, [src("members", ["email", "full_name"])]);
    expect(errors.some((e) => e.column === "name" && /generated/.test(e.message))).toBe(true);
  });

  it("rejects a write to a column that doesn't exist on the target", () => {
    const plan = planWith({
      targetTable: "payments",
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "copy", sourceColumn: "x", targetColumn: "not_a_real_column" },
      ],
    });
    const { errors } = validateMappingPlan(plan, [src("src", ["x", "amount"])]);
    expect(errors.some((e) => e.column === "not_a_real_column" && /not a column/.test(e.message))).toBe(true);
  });

  it("rejects the same target column written twice", () => {
    const plan = planWith({
      targetTable: "payments",
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "copy", sourceColumn: "a", targetColumn: "amount" },
        { kind: "rename", sourceColumn: "b", targetColumn: "amount" },
      ],
    });
    const { errors } = validateMappingPlan(plan, [src("src", ["a", "b"])]);
    expect(errors.some((e) => e.column === "amount" && /more than one/.test(e.message))).toBe(true);
  });

  it("warns (default) on an extra source column that will be dropped, errors under 'fail'", () => {
    const base = planWith({
      targetTable: "payments",
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [
        {
          sourceColumn: "member_id",
          targetColumn: "user_id",
          resolveVia: "member_id_to_profile_id",
          onUnresolved: "set_null",
        },
      ],
    });
    const source = [src("src", ["member_id", "amount", "legacy_junk"])];

    const warn = validateMappingPlan(base, source);
    expect(warn.errors).toEqual([]);
    expect(warn.warnings.some((w) => w.column === "legacy_junk" && /dropped/.test(w.message))).toBe(true);

    base.tables[0].unmappedSourcePolicy = "fail";
    const fail = validateMappingPlan(base, source);
    expect(fail.errors.some((e) => e.column === "legacy_junk")).toBe(true);

    base.tables[0].unmappedSourcePolicy = "drop";
    const drop = validateMappingPlan(base, source);
    expect(drop.warnings).toEqual([]);
    expect(drop.errors).toEqual([]);
  });

  it("does not flag a same-name extra source column (it auto-copies)", () => {
    const plan = planWith({
      targetTable: "payments",
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [
        {
          sourceColumn: "member_id",
          targetColumn: "user_id",
          resolveVia: "member_id_to_profile_id",
          onUnresolved: "set_null",
        },
      ],
    });
    // `amount` is a real payments column → same-name auto-copy, not "extra".
    const { warnings } = validateMappingPlan(plan, [src("src", ["member_id", "amount"])]);
    expect(warnings).toEqual([]);
  });

  it("flags an unconsumed same-name source whose target is GENERATED (can't auto-copy)", () => {
    const plan = planWith({
      targetTable: "profiles",
      sourceTable: "members",
      idStrategy: { kind: "source_column", column: "auth_user_id" },
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "generated", targetColumn: "referral_code", generator: "referral_code" },
      ],
    });
    // `name` (generated target) can't auto-copy → dropped; `email` (real, non-generated) auto-copies.
    const { errors, warnings } = validateMappingPlan(plan, [src("members", ["auth_user_id", "email", "name"])]);
    expect(errors).toEqual([]);
    expect(warnings.some((w) => w.column === "name" && /dropped/.test(w.message))).toBe(true);
  });

  it("skips disabled tables", () => {
    const plan = planWith({ targetTable: "member_camp_years" });
    plan.tables[0].enabled = false;
    expect(validateMappingPlan(plan, []).errors).toEqual([]);
  });
});

describe("validateMappingPlan — WAFW default", () => {
  // A realistic source whose same-name columns satisfy the required targets the default plan
  // doesn't explicitly map, and whose renamed columns the plan consumes.
  // The live (post-port) Waffles source: source table + FK column names already match PlayaOS, so the
  // plan only needs the org_id stamp + the resolved-auth-id remaps.
  const SOURCES: SourceTableSchema[] = [
    src("profiles", ["id", "email", "name", "first_name", "last_name", "referral_code", "referred_by_user_id"]),
    src("member_camp_years", ["year", "user_id"]),
    src("applications", [
      "year",
      "user_id",
      "referred_by_user_id",
      "reviewed_by_user_id",
      "decision_made_by_user_id",
      "assigned_interviewer_id",
    ]),
    src("payments", ["amount", "user_id"]),
    src("dues_payments", ["payment_id", "description", "price", "total", "user_id", "paid_by_user_id"]),
    src("shelters", ["shelter_type", "year", "owner_user_id", "rv_dues_payer_user_id"]),
    src("shelter_assignments", ["shelter_id", "user_id"]),
    src("fee_tiers", ["name", "display_name", "amount", "year"]),
    src("fee_assignments", ["user_id", "year", "fee_tier_id", "assigned_by"]),
    src("givebutter_widgets", ["category", "widget_id"]),
    src("givebutter_active_tier", ["tier", "campaign_id", "item_id", "updated_at"]),
    src("email_logs", ["id", "email_type", "subject", "created_at", "status", "retry_count"]),
    src("important_dates", ["title", "date", "year"]),
    src("packing_list_categories", ["name"]),
    src("packing_list_items", ["category_id", "name"]),
    src("checklist_categories", ["name"]),
    src("checklist_items", ["category_id", "name"]),
    src("member_tags", ["name"]),
    src("member_tag_assignments", ["user_id", "tag_id", "assigned_by"]),
    src("documents", ["name", "document_type", "year"]),
    src("document_signatures", ["document_id", "user_id", "application_id"]),
    src("shift_types", ["name"]),
    src("shifts", ["shift_type_id", "shift_date", "year"]),
    src("shift_signups", ["shift_id", "user_id", "signed_up_by_user_id"]),
    src("interviewers", ["user_id"]),
    src("interviewer_availability", ["interviewer_id", "day_of_week", "start_time", "end_time"]),
    src("availability_overrides", ["interviewer_id", "override_date", "override_type"]),
    src("booking_links", ["slug"]),
    src("interview_bookings", [
      "booking_link_id",
      "application_id",
      "interviewer_id",
      "candidate_name",
      "candidate_email",
      "starts_at",
      "ends_at",
      "candidate_timezone",
    ]),
    src("meetings", ["title", "created_by"]),
    src("meeting_date_options", ["meeting_id", "starts_at"]),
    src("meeting_rsvps", ["meeting_id", "date_option_id", "user_id"]),
    src("scholarships", ["user_id", "promo_code", "discount_amount", "year"]),
    src("refund_events", [
      "givebutter_refund_id",
      "givebutter_transaction_id",
      "amount",
      "refunded_at",
      "payment_id",
      "linked_by",
      "raw_payload",
    ]),
    src("playa_resources", ["title", "category"]),
    src("sap_allocations", []),
    src("sap_assignments", ["user_id"]),
    src("sap_day_allocations", ["access_date"]),
    src("bike_types", ["name"]),
    src("bike_inventory", ["bike_id", "type_id"]),
    src("bike_rentals", ["member_id", "type_id"]),
    src("email_broadcasts", ["subject", "body", "year"]),
    src("email_broadcast_recipients", ["broadcast_id", "user_id", "email"]),
    src("device_tokens", ["user_id", "token"]),
    src("dismissed_duplicates", ["profile_id_a", "profile_id_b"]),
    src("app_config", []),
    src("application_audit_logs", ["application_id", "action"]),
  ];

  it("requires explicit payer and base-dues camp years, then validates the realistic source", () => {
    const { errors } = validateMappingPlan(WAFW_DEFAULT_PLAN, SOURCES);
    expect(errors).toEqual([
      expect.objectContaining({ table: "shelter_payer_requests", column: "year" }),
      {
        table: "givebutter_tier_mappings",
        message: "Select the source camp year the base dues Givebutter selection belongs to",
      },
    ]);
    const configured: MappingPlan = {
      ...WAFW_DEFAULT_PLAN,
      tables: WAFW_DEFAULT_PLAN.tables.map((table) =>
        table.targetTable === "shelter_payer_requests"
          ? {
              ...table,
              columns: [...table.columns, { kind: "constant" as const, targetColumn: "year", value: "2024" }],
            }
          : table.targetTable === "givebutter_tier_mappings"
            ? { ...table, campYear: 2024 }
            : table,
      ),
    };
    expect(validateMappingPlan(configured, SOURCES).errors).toEqual([]);
  });

  it("rejects a typed-in fee_tier_id for the base-dues selection (it resolves through the fee_tiers id-map)", () => {
    const configured: MappingPlan = {
      ...WAFW_DEFAULT_PLAN,
      tables: WAFW_DEFAULT_PLAN.tables.map((table) =>
        table.targetTable === "givebutter_tier_mappings"
          ? {
              ...table,
              campYear: 2024,
              columns: [
                ...table.columns,
                {
                  kind: "constant" as const,
                  targetColumn: "fee_tier_id",
                  value: "11111111-1111-4111-8111-111111111111",
                },
              ],
            }
          : table,
      ),
    };
    const errors = validateMappingPlan(configured, SOURCES).errors.filter(
      (e) => e.table === "givebutter_tier_mappings",
    );
    expect(errors.some((e) => e.column === "fee_tier_id" && /resolved from the imported/.test(e.message))).toBe(true);
  });

  it("rejects an out-of-range base-dues camp year", () => {
    const configured: MappingPlan = {
      ...WAFW_DEFAULT_PLAN,
      tables: WAFW_DEFAULT_PLAN.tables.map((table) =>
        table.targetTable === "givebutter_tier_mappings" ? { ...table, campYear: 26 } : table,
      ),
    };
    expect(
      validateMappingPlan(configured, SOURCES).errors.some(
        (e) => e.table === "givebutter_tier_mappings" && /camp year/.test(e.message),
      ),
    ).toBe(true);
  });

  it("treats the auth_provisioned id column as consumed, not dropped", () => {
    const { warnings } = validateMappingPlan(WAFW_DEFAULT_PLAN, SOURCES);
    expect(warnings.find((w) => w.table === "profiles" && w.column === "id")).toBeUndefined();
  });
});
