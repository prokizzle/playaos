import { describe, expect, it } from "vitest";

import type { MappingPlan } from "./migration-mapping-types";
import { migrationPlanSchema, targetTableNameSchema } from "./migration-plan-schema";

const VALID_PLAN: MappingPlan = {
  version: 1,
  sourceProfile: "wafw",
  unmappedSourcePolicy: "warn",
  tables: [
    {
      sourceTable: "members",
      targetTable: "profiles",
      enabled: true,
      idStrategy: { kind: "source_column", column: "auth_user_id" },
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "copy", sourceColumn: "email", targetColumn: "email" },
        {
          kind: "split",
          sourceColumn: "name",
          transform: "split_name_on_first_space",
          targetColumns: ["first", "last"],
        },
        { kind: "drop", sourceColumn: "legacy" },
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
          columns: [{ kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" }],
        },
      ],
    },
  ],
};

describe("migrationPlanSchema", () => {
  it("accepts a fully-populated valid plan", () => {
    const result = migrationPlanSchema.safeParse(VALID_PLAN);
    expect(result.success).toBe(true);
  });

  it("rejects an unknown target table", () => {
    const bad = { ...VALID_PLAN, tables: [{ ...VALID_PLAN.tables[0], targetTable: "legacy_listings" }] };
    expect(migrationPlanSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects the wrong version literal", () => {
    expect(migrationPlanSchema.safeParse({ ...VALID_PLAN, version: 2 }).success).toBe(false);
  });

  it("rejects a name split with the wrong column arity", () => {
    const bad = {
      ...VALID_PLAN,
      tables: [
        {
          ...VALID_PLAN.tables[0],
          columns: [
            {
              kind: "split",
              sourceColumn: "name",
              transform: "split_name_on_first_space",
              targetColumns: ["only-one"],
            },
          ],
        },
      ],
    };
    expect(migrationPlanSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects a non-object body", () => {
    expect(migrationPlanSchema.safeParse(null).success).toBe(false);
    expect(migrationPlanSchema.safeParse("nope").success).toBe(false);
  });
});

describe("targetTableNameSchema", () => {
  it("accepts each of the nine target tables and rejects others", () => {
    for (const t of [
      "profiles",
      "applications",
      "member_camp_years",
      "payments",
      "dues_payments",
      "shelters",
      "shelter_assignments",
      "fee_assignments",
      "discounts_applied",
    ]) {
      expect(targetTableNameSchema.safeParse(t).success).toBe(true);
    }
    expect(targetTableNameSchema.safeParse("members").success).toBe(false);
  });
});
