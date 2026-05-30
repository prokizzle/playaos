import { describe, expect, it } from "vitest";

import { tierEligibilityRule, tierEligibilityRules } from "./tier-eligibility-rule";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

describe("tierEligibilityRule", () => {
  it("parses profile rule with op eq", () => {
    expect(
      tierEligibilityRule.parse({
        source: "profile",
        field: "membership_type",
        op: "eq",
        value: "veteran",
      }),
    ).toMatchObject({ source: "profile", op: "eq" });
  });

  it("parses profile rule with op neq", () => {
    expect(
      tierEligibilityRule.parse({
        source: "profile",
        field: "city",
        op: "neq",
        value: "Reno",
      }),
    ).toMatchObject({ source: "profile", op: "neq" });
  });

  it("parses profile rule with op in", () => {
    expect(
      tierEligibilityRule.parse({
        source: "profile",
        field: "role",
        op: "in",
        value: ["admin", "lead"],
      }),
    ).toMatchObject({ source: "profile", op: "in" });
  });

  it("parses profile rule with op not_in", () => {
    expect(
      tierEligibilityRule.parse({
        source: "profile",
        field: "role",
        op: "not_in",
        value: ["banned"],
      }),
    ).toMatchObject({ source: "profile", op: "not_in" });
  });

  it("parses commitment rule with op >= and numeric value", () => {
    expect(
      tierEligibilityRule.parse({
        source: "commitment",
        field: "shifts_committed",
        op: ">=",
        value: 6,
      }),
    ).toMatchObject({ source: "commitment", op: ">=", value: 6 });
  });

  it("parses commitment rule with op eq and boolean value", () => {
    expect(
      tierEligibilityRule.parse({
        source: "commitment",
        field: "early_arrival",
        op: "eq",
        value: true,
      }),
    ).toMatchObject({ source: "commitment", op: "eq", value: true });
  });

  it("parses add_on purchased rule", () => {
    expect(
      tierEligibilityRule.parse({
        source: "add_on",
        addOnId: UUID_A,
        op: "purchased",
      }),
    ).toMatchObject({ source: "add_on", op: "purchased" });
  });

  it("parses add_on not_purchased rule", () => {
    expect(
      tierEligibilityRule.parse({
        source: "add_on",
        addOnId: UUID_A,
        op: "not_purchased",
      }),
    ).toMatchObject({ source: "add_on", op: "not_purchased" });
  });

  it("parses add_on any_purchased rule with multiple ids", () => {
    expect(
      tierEligibilityRule.parse({
        source: "add_on",
        addOnIds: [UUID_A, UUID_B],
        op: "any_purchased",
      }),
    ).toMatchObject({ source: "add_on", op: "any_purchased" });
  });

  it("rejects profile rule with unknown op", () => {
    expect(
      tierEligibilityRule.safeParse({
        source: "profile",
        field: "membership_type",
        op: ">=",
        value: "veteran",
      }).success,
    ).toBe(false);
  });

  it("rejects commitment rule with op in", () => {
    expect(
      tierEligibilityRule.safeParse({
        source: "commitment",
        field: "shifts_committed",
        op: "in",
        value: 6,
      }).success,
    ).toBe(false);
  });

  it("rejects add_on rule with op eq", () => {
    expect(
      tierEligibilityRule.safeParse({
        source: "add_on",
        addOnId: UUID_A,
        op: "eq",
      }).success,
    ).toBe(false);
  });

  it("rejects profile rule missing field", () => {
    expect(
      tierEligibilityRule.safeParse({
        source: "profile",
        op: "eq",
        value: "veteran",
      }).success,
    ).toBe(false);
  });

  it("rejects add_on any_purchased rule with empty addOnIds", () => {
    expect(
      tierEligibilityRule.safeParse({
        source: "add_on",
        addOnIds: [],
        op: "any_purchased",
      }).success,
    ).toBe(false);
  });

  it("rejects add_on rule with non-uuid addOnId", () => {
    expect(
      tierEligibilityRule.safeParse({
        source: "add_on",
        addOnId: "not-a-uuid",
        op: "purchased",
      }).success,
    ).toBe(false);
  });

  it("parses empty array via tierEligibilityRules", () => {
    expect(tierEligibilityRules.parse([])).toEqual([]);
  });

  it("rejects profile.in with scalar value (must be array)", () => {
    expect(
      tierEligibilityRule.safeParse({
        source: "profile",
        field: "role",
        op: "in",
        value: "admin",
      }).success,
    ).toBe(false);
  });

  it("rejects profile.not_in with scalar value (must be array)", () => {
    expect(
      tierEligibilityRule.safeParse({
        source: "profile",
        field: "role",
        op: "not_in",
        value: "banned",
      }).success,
    ).toBe(false);
  });

  it("rejects profile.in with empty array", () => {
    expect(
      tierEligibilityRule.safeParse({
        source: "profile",
        field: "role",
        op: "in",
        value: [],
      }).success,
    ).toBe(false);
  });

  it("parses profile.in with non-empty array", () => {
    expect(
      tierEligibilityRule.parse({
        source: "profile",
        field: "role",
        op: "in",
        value: ["admin", "lead"],
      }),
    ).toMatchObject({ source: "profile", op: "in", value: ["admin", "lead"] });
  });

  it("parses profile.eq with array value (eq accepts any value)", () => {
    expect(
      tierEligibilityRule.parse({
        source: "profile",
        field: "tags",
        op: "eq",
        value: ["a", "b"],
      }),
    ).toMatchObject({ source: "profile", op: "eq" });
  });

  it("rejects commitment rule with op in (not in commitment op set)", () => {
    expect(
      tierEligibilityRule.safeParse({
        source: "commitment",
        field: "shifts_committed",
        op: "in",
        value: [1, 2],
      }).success,
    ).toBe(false);
  });
});
