import { describe, expect, it } from "vitest";

import { PROFILE_ELIGIBILITY_FIELDS } from "./profile-eligibility-fields";

describe("PROFILE_ELIGIBILITY_FIELDS", () => {
  it("is exported and non-empty", () => {
    expect(Array.isArray(PROFILE_ELIGIBILITY_FIELDS)).toBe(true);
    expect(PROFILE_ELIGIBILITY_FIELDS.length).toBeGreaterThan(0);
  });

  it("contains an entry for field: 'transportMode'", () => {
    const entry = PROFILE_ELIGIBILITY_FIELDS.find((f) => f.field === "transportMode");
    expect(entry).toBeDefined();
  });

  it("transportMode entry has non-empty enumValues", () => {
    const entry = PROFILE_ELIGIBILITY_FIELDS.find((f) => f.field === "transportMode");
    expect(entry?.enumValues).toBeDefined();
    expect(entry?.enumValues?.length ?? 0).toBeGreaterThan(0);
  });

  it("all enum values have non-empty value + label strings", () => {
    for (const field of PROFILE_ELIGIBILITY_FIELDS) {
      if (!field.enumValues) continue;
      for (const option of field.enumValues) {
        expect(option.value.length).toBeGreaterThan(0);
        expect(option.label.length).toBeGreaterThan(0);
      }
    }
  });

  it("has no duplicate value within transportMode", () => {
    const entry = PROFILE_ELIGIBILITY_FIELDS.find((f) => f.field === "transportMode");
    const values = entry?.enumValues?.map((o) => o.value) ?? [];
    expect(new Set(values).size).toBe(values.length);
  });

  it("has no duplicate field across the top-level array", () => {
    const fields = PROFILE_ELIGIBILITY_FIELDS.map((f) => f.field);
    expect(new Set(fields).size).toBe(fields.length);
  });
});
