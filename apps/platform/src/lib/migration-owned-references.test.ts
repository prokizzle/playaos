// @vitest-environment node
import { describe, expect, it } from "vitest";

import { fanoutKey } from "./migration-camp-year-steps";
import type { FanoutMapping, MappingPlan, TableMapping, TargetTableName } from "./migration-mapping-types";
import {
  aliasedColumnWrites,
  assertCanonicalColumns,
  assertOwnedReferences,
  autoCopyTargets,
  keysWriting,
  remapOwner,
  TRANSFORM_OWNED_WRITES,
  unownedReferences,
  unprovenRemaps,
} from "./migration-owned-references";
import { mapKeyOf } from "./migration-provenance";
import { RunPrerequisiteError } from "./migration-run-errors";
import { canonicalColumnFor, ownedReferenceColumns, TARGET_TABLE_OBJECTS } from "./migration-target-schema";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

function mapping(table: Partial<TableMapping> & Pick<TableMapping, "targetTable">): TableMapping {
  return {
    sourceTable: table.sourceTable ?? "src",
    enabled: true,
    idStrategy: { kind: "auto" },
    columns: [],
    fkRemaps: [],
    ...table,
  };
}

function planOf(...tables: TableMapping[]): MappingPlan {
  return { version: 1, sourceProfile: "custom", unmappedSourcePolicy: "warn", tables };
}

const UNRELATED_CODE = "00000000-0000-4000-8000-0000000000c0";

describe("unownedReferences — a scholarship's discount code", () => {
  it("refuses a constant onto an existing code", () => {
    const plan = planOf(
      mapping({
        targetTable: "scholarships",
        columns: [{ kind: "constant", targetColumn: "discount_code_id", value: UNRELATED_CODE }],
      }),
    );

    expect(unownedReferences(plan)).toEqual([
      expect.objectContaining({ table: "scholarships", column: "discount_code_id", parent: "discount_codes" }),
    ]);
  });

  it.each([
    { kind: "copy", sourceColumn: "discount_code_id", targetColumn: "discount_code_id" },
    { kind: "rename", sourceColumn: "code_ref", targetColumn: "discount_code_id" },
    { kind: "generated", targetColumn: "discount_code_id", generator: "new_uuid" },
    { kind: "value_map", sourceColumn: "code", targetColumn: "discount_code_id", map: { a: UNRELATED_CODE } },
  ] as const)("refuses a $kind mapping onto it", (column) => {
    const plan = planOf(mapping({ targetTable: "scholarships", columns: [column as never] }));

    expect(unownedReferences(plan)).toContainEqual(
      expect.objectContaining({ table: "scholarships", column: "discount_code_id" }),
    );
  });

  it("refuses a remap through a key that writes another table's rows", () => {
    const plan = planOf(
      mapping({
        targetTable: "scholarships",
        fkRemaps: [
          {
            sourceColumn: "id",
            targetColumn: "discount_code_id",
            resolveVia: "table_id",
            mapKey: "payments",
            onUnresolved: "set_null",
          },
        ],
      }),
    );

    expect(unownedReferences(plan)).toEqual([
      expect.objectContaining({ column: "discount_code_id", message: expect.stringContaining('key "payments"') }),
    ]);
  });

  it("refuses a remap through a free-text key no mapping writes", () => {
    const plan = planOf(
      mapping({
        targetTable: "scholarships",
        fkRemaps: [
          {
            sourceColumn: "id",
            targetColumn: "discount_code_id",
            resolveVia: "table_id",
            mapKey: "codes-from-elsewhere",
            onUnresolved: "set_null",
          },
        ],
      }),
    );

    expect(unownedReferences(plan)).toHaveLength(1);
  });

  it("refuses the member map onto a non-profile parent", () => {
    const plan = planOf(
      mapping({
        targetTable: "scholarships",
        fkRemaps: [
          {
            sourceColumn: "id",
            targetColumn: "discount_code_id",
            resolveVia: "member_id_to_profile_id",
            onUnresolved: "set_null",
          },
        ],
      }),
    );

    expect(unownedReferences(plan)).toHaveLength(1);
  });

  it("accepts the remap through the synthesized codes' own key", () => {
    const plan = planOf(
      mapping({
        targetTable: "scholarships",
        fkRemaps: [
          {
            sourceColumn: "id",
            targetColumn: "discount_code_id",
            resolveVia: "table_id",
            mapKey: "scholarships:discount_codes",
            onUnresolved: "set_null",
          },
        ],
      }),
    );

    expect(unownedReferences(plan)).toEqual([]);
  });

  it("ignores a disabled mapping", () => {
    const plan = planOf(
      mapping({
        targetTable: "scholarships",
        enabled: false,
        columns: [{ kind: "constant", targetColumn: "discount_code_id", value: UNRELATED_CODE }],
      }),
    );

    expect(unownedReferences(plan)).toEqual([]);
  });

  it("never auto-copies a same-name source column into it", () => {
    expect(autoCopyTargets({ targetTable: "scholarships" }).has("discount_code_id")).toBe(false);
    expect(autoCopyTargets({ targetTable: "scholarships" }).has("reason")).toBe(true);
  });
});

describe("unownedReferences — fee tiers", () => {
  const tierFanout: FanoutMapping = {
    sourceColumn: "fee_tier_id",
    targetTable: "fee_assignments",
    whenNull: "skip",
    parentUserIdColumn: "user_id",
    yearColumn: "year",
    yearFrom: "year_joined_or_created_at",
    columns: [{ kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" }],
  };

  it("refuses a fan-out copying a raw tier id", () => {
    const plan = planOf(mapping({ targetTable: "member_camp_years", fanouts: [tierFanout] }));

    expect(unownedReferences(plan)).toEqual([
      expect.objectContaining({ table: "fee_assignments", column: "fee_tier_id", parent: "fee_tiers" }),
    ]);
  });

  it("does not flag the fan-out's own parent profile column", () => {
    const plan = planOf(mapping({ targetTable: "member_camp_years", fanouts: [{ ...tierFanout, columns: [] }] }));

    expect(unownedReferences(plan)).toEqual([]);
  });

  it("refuses a constant tier on fee_assignments", () => {
    const plan = planOf(
      mapping({
        targetTable: "fee_assignments",
        columns: [{ kind: "constant", targetColumn: "fee_tier_id", value: UNRELATED_CODE }],
      }),
    );

    expect(unownedReferences(plan)).toContainEqual(expect.objectContaining({ column: "fee_tier_id" }));
  });
});

describe("keysWriting", () => {
  it("includes the default plan's keys for a parent the plan itself does not import", () => {
    expect(keysWriting("discount_codes", planOf())).toContain("scholarships:discount_codes");
  });

  it("includes a fan-out's key onto the parent", () => {
    const fanout: FanoutMapping = {
      sourceColumn: "tier",
      targetTable: "fee_tiers",
      whenNull: "skip",
      parentUserIdColumn: "org_id",
      yearColumn: "year",
      yearFrom: "year_joined_or_created_at",
      columns: [],
    };
    const plan = planOf(mapping({ targetTable: "member_camp_years", fanouts: [fanout] }));

    expect(keysWriting("fee_tiers", plan)).toContain(fanoutKey(fanout));
  });

  it("uses the same key as the provenance writer", () => {
    for (const table of WAFW_DEFAULT_PLAN.tables)
      expect(keysWriting(table.targetTable, planOf())).toContain(mapKeyOf(table));
  });
});

/**
 * This proves that no write of the default plan onto a reference to an imported parent (a column, a
 * remap, the member map for profiles, a fan-out) bypasses the parent's import, on every enabled table.
 * It does not prove every such column is written. Five never are, each safely:
 * - givebutter_tier_mappings.fee_tier_id: set by `wafw_base_dues_provider` through the fee_tiers id
 *   map and auto-copied, as `TRANSFORM_OWNED_WRITES` declares.
 * - personal_items.container_id, packing_item_placements.container_id: the global packing path
 *   builds these rows in code from the containers id map (`runPackingTable`), with no auto-copy.
 * - document_signatures.application_id, dues_payments.fee_tier_id: the WAFW source has no such
 *   column (apps/wafflecamp/src/types/database.ts), so nothing auto-copies into them.
 */
describe("the default plan", () => {
  it("writes every reference to an imported parent through that parent's import", () => {
    expect(unownedReferences(WAFW_DEFAULT_PLAN)).toEqual([]);
    expect(() => assertOwnedReferences(WAFW_DEFAULT_PLAN)).not.toThrow();
  });
});

describe("assertOwnedReferences", () => {
  it("refuses with reference_unowned before anything is written", () => {
    const plan = planOf(
      mapping({
        targetTable: "scholarships",
        columns: [{ kind: "constant", targetColumn: "discount_code_id", value: UNRELATED_CODE }],
      }),
    );

    expect(() => assertOwnedReferences(plan)).toThrow(RunPrerequisiteError);
    try {
      assertOwnedReferences(plan);
    } catch (err) {
      expect((err as RunPrerequisiteError).reason).toBe("reference_unowned");
      expect((err as Error).message).toContain("scholarships.discount_code_id");
      expect((err as Error).message).toContain("Nothing was imported");
    }
  });
});

/**
 * The ratchet: every foreign key from an importer target to another importer target, read from the
 * Drizzle schema. A new one changes this list, and so must be reviewed for how the plan resolves it.
 */
describe("ownedReferenceColumns", () => {
  it("covers every foreign key between importer targets", () => {
    const all = Object.keys(TARGET_TABLE_OBJECTS)
      .sort()
      .flatMap((table) =>
        [...ownedReferenceColumns(table as TargetTableName)]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([column, parent]) => `${table}.${column} -> ${parent}`),
      );

    expect(all).toContain("scholarships.discount_code_id -> discount_codes");
    expect(all).toContain("fee_assignments.fee_tier_id -> fee_tiers");
    expect(all).toMatchInlineSnapshot(`
      [
        "application_audit_logs.application_id -> applications",
        "applications.assigned_interviewer_id -> profiles",
        "applications.decision_made_by_user_id -> profiles",
        "applications.referred_by_user_id -> profiles",
        "applications.reviewed_by_user_id -> profiles",
        "applications.user_id -> profiles",
        "availability_overrides.interviewer_id -> interviewers",
        "bike_inventory.current_renter_id -> profiles",
        "bike_inventory.owner_id -> profiles",
        "bike_inventory.type_id -> bike_types",
        "bike_rentals.bike_id -> bike_inventory",
        "bike_rentals.checked_out_by -> profiles",
        "bike_rentals.member_id -> profiles",
        "bike_rentals.returned_to -> profiles",
        "bike_rentals.type_id -> bike_types",
        "bike_rentals.waiver_document_id -> documents",
        "checklist_items.category_id -> checklist_categories",
        "discounts_applied.applied_by -> profiles",
        "discounts_applied.discount_code_id -> discount_codes",
        "discounts_applied.user_id -> profiles",
        "dismissed_duplicates.dismissed_by -> profiles",
        "document_signatures.application_id -> applications",
        "document_signatures.document_id -> documents",
        "document_signatures.user_id -> profiles",
        "dues_payments.fee_tier_id -> fee_tiers",
        "dues_payments.paid_by_user_id -> profiles",
        "dues_payments.payment_id -> payments",
        "dues_payments.user_id -> profiles",
        "email_broadcast_recipients.broadcast_id -> email_broadcasts",
        "email_broadcast_recipients.user_id -> profiles",
        "email_broadcasts.sent_by -> profiles",
        "email_logs.broadcast_id -> email_broadcasts",
        "email_logs.user_id -> profiles",
        "fee_assignments.assigned_by -> profiles",
        "fee_assignments.fee_tier_id -> fee_tiers",
        "fee_assignments.user_id -> profiles",
        "givebutter_tier_mappings.fee_tier_id -> fee_tiers",
        "interview_bookings.application_id -> applications",
        "interview_bookings.booking_link_id -> booking_links",
        "interview_bookings.interviewer_id -> interviewers",
        "interviewer_availability.interviewer_id -> interviewers",
        "interviewers.user_id -> profiles",
        "meeting_date_options.meeting_id -> meetings",
        "meeting_rsvps.date_option_id -> meeting_date_options",
        "meeting_rsvps.meeting_id -> meetings",
        "meeting_rsvps.user_id -> profiles",
        "meetings.created_by -> profiles",
        "member_camp_years.user_id -> profiles",
        "member_tag_assignments.assigned_by -> profiles",
        "member_tag_assignments.tag_id -> member_tags",
        "member_tag_assignments.user_id -> profiles",
        "packing_item_placements.container_id -> containers",
        "packing_list_items.category_id -> packing_list_categories",
        "payments.user_id -> profiles",
        "personal_items.container_id -> containers",
        "profile_calendar_feed_tokens.profile_id -> profiles",
        "profiles.referred_by_user_id -> profiles",
        "refund_events.linked_by -> profiles",
        "refund_events.payment_id -> payments",
        "sap_assignments.user_id -> profiles",
        "scholarships.discount_code_id -> discount_codes",
        "scholarships.user_id -> profiles",
        "shelter_assignments.shelter_id -> shelters",
        "shelter_assignments.user_id -> profiles",
        "shelter_payer_requests.payer_id -> profiles",
        "shelter_payer_requests.requester_id -> profiles",
        "shelters.owner_user_id -> profiles",
        "shelters.rv_dues_payer_user_id -> profiles",
        "shift_signups.shift_id -> shifts",
        "shift_signups.signed_up_by_user_id -> profiles",
        "shift_signups.user_id -> profiles",
        "shifts.shift_type_id -> shift_types",
      ]
    `);
  });
});

describe("autoCopyTargets — row transforms", () => {
  it("auto-copies the tier the base dues provider resolved through the fee_tiers id map", () => {
    const targets = autoCopyTargets({
      targetTable: "givebutter_tier_mappings",
      rowTransform: "wafw_base_dues_provider",
    });

    expect(targets.has("fee_tier_id")).toBe(true);
  });

  it("does not auto-copy that tier for a mapping without the transform", () => {
    expect(autoCopyTargets({ targetTable: "givebutter_tier_mappings" }).has("fee_tier_id")).toBe(false);
  });

  it("does not let a transform's declaration open an owned column of another target", () => {
    const targets = autoCopyTargets({ targetTable: "fee_assignments", rowTransform: "wafw_base_dues_provider" });

    expect(targets.has("fee_tier_id")).toBe(false);
  });

  it("does not let a transform open an owned column it does not declare", () => {
    const mapping = { targetTable: "scholarships", rowTransform: "wafw_scholarship_discount_code" } as const;

    expect(autoCopyTargets(mapping).has("discount_code_id")).toBe(false);
  });

  it("declares only references to an imported parent of the transform's own target", () => {
    for (const [transform, declared] of Object.entries(TRANSFORM_OWNED_WRITES)) {
      const owned = ownedReferenceColumns(declared.target);
      for (const column of declared.columns) expect(owned.has(column), `${transform} ${column}`).toBe(true);
    }
    expect(Object.keys(TRANSFORM_OWNED_WRITES)).toEqual(["wafw_base_dues_provider"]);
  });
});

/** #2512, Copilot r4562590121: a rule keyed on a column name compares the DB name the writer inserts. */
describe("a column named by its property-form alias", () => {
  const tierRemap = (mapKey: string) =>
    ({
      sourceColumn: "fee_tier_id",
      targetColumn: "feeTierId",
      resolveVia: "table_id",
      mapKey,
      onUnresolved: "set_null",
    }) as const;

  it("names the DB column the writer inserts", () => {
    expect(canonicalColumnFor("fee_assignments", "feeTierId")).toBe("fee_tier_id");
    expect(canonicalColumnFor("fee_assignments", "fee_tier_id")).toBe("fee_tier_id");
    expect(canonicalColumnFor("fee_assignments", "not_a_column")).toBe("not_a_column");
  });

  it.each([
    { kind: "constant", targetColumn: "feeTierId", value: UNRELATED_CODE },
    { kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "feeTierId" },
  ] as const)("holds a $kind onto feeTierId to the fee_tier_id rule", (column) => {
    const plan = planOf(mapping({ targetTable: "fee_assignments", columns: [column as never] }));

    expect(unownedReferences(plan)).toContainEqual(
      expect.objectContaining({ table: "fee_assignments", column: "feeTierId", parent: "fee_tiers" }),
    );
  });

  it("holds an alias remap to its parent's import", () => {
    expect(
      unownedReferences(planOf(mapping({ targetTable: "fee_assignments", fkRemaps: [tierRemap("payments")] }))),
    ).toHaveLength(1);
  });

  it("holds an alias in a fan-out to the rule; an alias of its parent column is the alias rule's", () => {
    const fanout: FanoutMapping = {
      sourceColumn: "fee_tier_id",
      targetTable: "fee_assignments",
      whenNull: "skip",
      parentUserIdColumn: "user_id",
      yearColumn: "year",
      yearFrom: "year_joined_or_created_at",
      columns: [
        { kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "feeTierId" },
        { kind: "copy", sourceColumn: "owner", targetColumn: "userId" },
      ],
    };
    const issues = unownedReferences(planOf(mapping({ targetTable: "member_camp_years", fanouts: [fanout] })));

    expect(issues).toEqual([expect.objectContaining({ column: "feeTierId", parent: "fee_tiers" })]);
    expect(aliasedColumnWrites(mapping({ targetTable: "member_camp_years", fanouts: [fanout] }))).toEqual([
      expect.objectContaining({ column: "feeTierId" }),
      expect.objectContaining({ column: "userId", canonical: "user_id" }),
    ]);
  });

  it("lists every alias a mapping writes, in its columns, remaps and fan-outs", () => {
    const m = mapping({
      targetTable: "fee_assignments",
      columns: [{ kind: "constant", targetColumn: "feeTierId", value: UNRELATED_CODE }],
      fkRemaps: [{ ...tierRemap("fee_tiers"), targetColumn: "fee_tier_id" }, tierRemap("fee_tiers")],
      fanouts: [
        {
          sourceColumn: "x",
          targetTable: "member_camp_years",
          whenNull: "skip",
          parentUserIdColumn: "userId",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [],
        },
      ],
    });

    expect(aliasedColumnWrites(m).map((i) => `${i.table}.${i.column}->${i.canonical}`)).toEqual([
      "fee_assignments.feeTierId->fee_tier_id",
      "fee_assignments.feeTierId->fee_tier_id",
      "member_camp_years.userId->user_id",
    ]);
  });

  it("refuses an alias with column_aliased, the default plan never", () => {
    const plan = planOf(
      mapping({ targetTable: "profiles", columns: [{ kind: "constant", targetColumn: "supabaseUserId", value: "x" }] }),
    );

    expect(() => assertCanonicalColumns(plan)).toThrow(expect.objectContaining({ reason: "column_aliased" }));
    expect(WAFW_DEFAULT_PLAN.tables.flatMap(aliasedColumnWrites)).toEqual([]);
    expect(() => assertCanonicalColumns(WAFW_DEFAULT_PLAN)).not.toThrow();
  });
});

/** #2512, Copilot r4562590050: the ownership evidence a run records for finalize. */
describe("remapOwner and unprovenRemaps", () => {
  const signupRemap = (mapKey: string, targetColumn = "shift_id") =>
    ({ sourceColumn: "shift_id", targetColumn, resolveVia: "table_id", mapKey, onUnresolved: "skip_row" }) as const;

  it("proves only a key that imports the column's parent", () => {
    const plan = planOf();

    expect(remapOwner(signupRemap("shifts"), "shift_signups", plan)).toBe("shifts");
    expect(remapOwner(signupRemap("shifts", "shiftId"), "shift_signups", plan)).toBe("shifts");
    for (const key of ["payments", "shifts-from-elsewhere"])
      expect(remapOwner(signupRemap(key), "shift_signups", plan)).toBeUndefined();
  });

  it("holds a recorded remap with no evidence, or evidence of another parent, as unproven", () => {
    const unproven = (fk: object) => unprovenRemaps({ targetTable: "shift_signups", fkRemaps: [fk as never] });

    expect(unproven({ ...signupRemap("shifts"), owns: "shifts" })).toEqual([]);
    expect(unproven(signupRemap("shifts"))).toHaveLength(1);
    expect(unproven({ ...signupRemap("payments"), owns: "payments" })).toHaveLength(1);
    expect(unproven({ ...signupRemap("x", "shiftId"), owns: "payments" })).toHaveLength(1);
  });
});

describe("unownedReferences — the member map (#2512)", () => {
  const signups = mapping({
    targetTable: "shift_signups",
    fkRemaps: [
      {
        sourceColumn: "member_id",
        targetColumn: "user_id",
        resolveVia: "member_id_to_profile_id",
        onUnresolved: "skip_row",
      },
    ],
  });
  const userIdIssues = (plan: MappingPlan) => unownedReferences(plan).filter((i) => i.column === "user_id");

  it("accepts a member remap through the plan's single profiles mapping", () => {
    expect(userIdIssues(planOf(mapping({ targetTable: "profiles", sourceTable: "members" }), signups))).toEqual([]);
  });

  it("refuses a member remap when two mappings produce profiles: no single member map exists", () => {
    const plan = planOf(
      mapping({ targetTable: "profiles", sourceTable: "members", enabled: false }),
      mapping({ targetTable: "profiles", sourceTable: "people" }),
      signups,
    );

    expect(userIdIssues(plan)).toMatchObject([{ table: "shift_signups", parent: "profiles" }]);
  });
});
