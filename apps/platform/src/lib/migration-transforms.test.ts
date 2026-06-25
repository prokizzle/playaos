// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  applyGenerator,
  applySplit,
  deriveFanoutYear,
  generateReferralCode,
  generateUuid,
  parseEmergencyContact,
  resolveMemberFk,
  splitNameOnFirstSpace,
} from "./migration-transforms";

describe("splitNameOnFirstSpace", () => {
  it("splits on the first space, last name keeps the remainder", () => {
    expect(splitNameOnFirstSpace("John Doe")).toEqual(["John", "Doe"]);
    expect(splitNameOnFirstSpace("Mary Jane Watson")).toEqual(["Mary", "Jane Watson"]);
  });
  it("handles single tokens and blanks", () => {
    expect(splitNameOnFirstSpace("Madonna")).toEqual(["Madonna", ""]);
    expect(splitNameOnFirstSpace("")).toEqual(["", ""]);
    expect(splitNameOnFirstSpace("   Jo   Schmo  ")).toEqual(["Jo", "Schmo"]);
  });
});

describe("parseEmergencyContact", () => {
  it("pulls name, parenthesized relationship, and phone", () => {
    expect(parseEmergencyContact("Jane Doe (Sister) 555-123-4567")).toEqual({
      name: "Jane Doe",
      relationship: "Sister",
      phone: "555-123-4567",
    });
  });
  it("handles name + phone with no relationship", () => {
    expect(parseEmergencyContact("John 5551234567")).toEqual({ name: "John", relationship: "", phone: "5551234567" });
  });
  it("returns empties for a blank string", () => {
    expect(parseEmergencyContact("")).toEqual({ name: "", relationship: "", phone: "" });
  });
  it("keeps just a name when there's nothing else", () => {
    expect(parseEmergencyContact("Mom")).toEqual({ name: "Mom", relationship: "", phone: "" });
  });

  // Characterization of the documented lossy/heuristic behavior — pins actual output so a future
  // regex tweak can't silently change it. The map-fields UI lets the operator correct these.
  it("does not mistake a digit-bearing name for a phone (needs 7+ digits)", () => {
    expect(parseEmergencyContact("Mary 3rd Johnson")).toEqual({
      name: "Mary 3rd Johnson",
      relationship: "",
      phone: "",
    });
  });
  it("absorbs an unparenthesized relationship into the name (lossy)", () => {
    expect(parseEmergencyContact("Sarah Sister 5551234567")).toEqual({
      name: "Sarah Sister",
      relationship: "",
      phone: "5551234567",
    });
  });
  it("captures an international phone and strips a stray leading + from the name", () => {
    expect(parseEmergencyContact("Bob +1 415 555 2671")).toEqual({
      name: "Bob",
      relationship: "",
      phone: "+1 415 555 2671",
    });
    expect(parseEmergencyContact("+ Jane 5551234567")).toEqual({ name: "Jane", relationship: "", phone: "5551234567" });
  });
  it("does not extract a separator-heavy run with fewer than 7 digits as a phone", () => {
    expect(parseEmergencyContact("Jo 1-2-3-4-5").phone).toBe("");
  });
  it("consumes a parenthesized area code so the open paren isn't orphaned into the name", () => {
    expect(parseEmergencyContact("Jane Doe (555) 123-4567")).toEqual({
      name: "Jane Doe",
      relationship: "",
      phone: "(555) 123-4567",
    });
  });
});

describe("applySplit", () => {
  it("dispatches name + emergency-contact splits aligned with the mapping", () => {
    expect(applySplit("split_name_on_first_space", "Jo Schmo")).toEqual(["Jo", "Schmo"]);
    expect(applySplit("parse_emergency_contact", "Jane (Sister) 555-1234")).toEqual(["Jane", "Sister", "555-1234"]);
  });
});

describe("generators", () => {
  it("generateReferralCode is 8 hex chars (fits varchar(12))", () => {
    // Deterministic format/length only — global collision handling is the execute engine's job.
    const code = generateReferralCode();
    expect(code).toMatch(/^[0-9a-f]{8}$/);
    expect(code.length).toBeLessThanOrEqual(12);
  });
  it("generateUuid returns a v4 uuid", () => {
    expect(generateUuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it("applyGenerator dispatches by id", () => {
    expect(applyGenerator("referral_code")).toMatch(/^[0-9a-f]{8}$/);
    expect(applyGenerator("new_uuid")).toMatch(/-/);
  });
});

describe("resolveMemberFk", () => {
  const lookup = new Map([["m1", "p1"]]);
  it("returns the resolved profile id", () => {
    expect(resolveMemberFk("m1", lookup, "fail")).toEqual({ kind: "value", value: "p1" });
  });
  it("applies set_null when unresolved", () => {
    expect(resolveMemberFk("m999", lookup, "set_null")).toEqual({ kind: "value", value: null });
    expect(resolveMemberFk(null, lookup, "set_null")).toEqual({ kind: "value", value: null });
  });
  it("skips the row when unresolved + skip_row", () => {
    expect(resolveMemberFk("m999", lookup, "skip_row")).toEqual({ kind: "skip" });
  });
  it("throws when unresolved + fail", () => {
    expect(() => resolveMemberFk("m999", lookup, "fail")).toThrow(/Could not resolve/);
  });
});

describe("deriveFanoutYear", () => {
  it("prefers year_joined (number or 4-digit string)", () => {
    expect(deriveFanoutYear({ year_joined: 2023, created_at: "2026-01-01" })).toBe(2023);
    expect(deriveFanoutYear({ year_joined: "2022" })).toBe(2022);
  });
  it("falls back to the year of created_at", () => {
    expect(deriveFanoutYear({ year_joined: null, created_at: "2026-06-24T00:00:00Z" })).toBe(2026);
  });
  it("returns null when neither is usable", () => {
    expect(deriveFanoutYear({ year_joined: null, created_at: null })).toBeNull();
    expect(deriveFanoutYear({ year_joined: "nope", created_at: "not-a-date" })).toBeNull();
  });
});
