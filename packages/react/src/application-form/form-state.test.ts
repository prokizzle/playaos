import type { Commitment } from "@playaos/api-client";
import { describe, expect, it } from "vitest";

import { defaultCommitmentValue, initialState, themeToStyle, validateCommitment } from "./form-state.js";

function integerCommitment(overrides: Partial<Commitment> = {}): Commitment {
  return {
    id: "c-shifts",
    name: "shifts",
    displayName: "Shifts",
    description: null,
    dataType: "integer",
    minValue: 2,
    maxValue: 6,
    ...overrides,
  };
}

function booleanCommitment(overrides: Partial<Commitment> = {}): Commitment {
  return {
    id: "c-build",
    name: "build",
    displayName: "Build week",
    description: null,
    dataType: "boolean",
    minValue: null,
    maxValue: null,
    ...overrides,
  };
}

describe("defaultCommitmentValue", () => {
  it("defaults booleans to false and integers to minValue or zero", () => {
    expect(defaultCommitmentValue(booleanCommitment())).toBe(false);
    expect(defaultCommitmentValue(integerCommitment({ minValue: null }))).toBe(0);
    expect(defaultCommitmentValue(integerCommitment({ minValue: 3 }))).toBe(3);
  });
});

describe("validateCommitment", () => {
  it("rejects non-integers and out-of-range integer values", () => {
    const def = integerCommitment();
    expect(validateCommitment(def, 2.5)).toMatch(/whole number/i);
    expect(validateCommitment(def, Number.NaN)).toMatch(/whole number/i);
    expect(validateCommitment(def, 1)).toMatch(/2 or more/i);
    expect(validateCommitment(def, 7)).toMatch(/6 or less/i);
  });

  it("accepts in-range integers", () => {
    expect(validateCommitment(integerCommitment(), 4)).toBeNull();
  });

  it("requires a boolean selection", () => {
    expect(validateCommitment(booleanCommitment(), undefined)).toMatch(/must be selected/i);
    expect(validateCommitment(booleanCommitment(), "yes" as unknown as boolean)).toMatch(/must be selected/i);
    expect(validateCommitment(booleanCommitment(), true)).toBeNull();
  });
});

describe("initialState", () => {
  it("seeds the referral code and empty commitments map", () => {
    const state = initialState("FRIEND42");
    expect(state.referral_code).toBe("FRIEND42");
    expect(state.commitments).toEqual({});
    expect(state.acknowledged_expectations).toBe(false);
  });
});

describe("themeToStyle", () => {
  it("maps only defined theme keys to CSS custom properties", () => {
    expect(themeToStyle(undefined)).toEqual({});
    expect(themeToStyle({ primary: "#112233", muted: undefined })).toEqual({
      "--paf-primary": "#112233",
    });
  });
});
