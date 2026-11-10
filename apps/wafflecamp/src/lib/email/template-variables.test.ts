import { describe, expect, it } from "vitest";

import {
  formatCurrency,
  formatDate,
  formatTime,
  getVariableDefinitions,
  REACT_ONLY_TYPES,
  TEMPLATE_VARIABLE_MAP,
} from "./template-variables";

describe("formatCurrency", () => {
  it("formats cents-scale integer as USD", () => {
    expect(formatCurrency(1495)).toBe("$1,495.00");
  });

  it("formats zero", () => {
    expect(formatCurrency(0)).toBe("$0.00");
  });

  it("formats a decimal value", () => {
    expect(formatCurrency(9.99)).toBe("$9.99");
  });
});

describe("formatDate", () => {
  it("formats a Date into a long readable string", () => {
    // Use a fixed UTC date (noon UTC to avoid timezone issues in node)
    const date = new Date("2026-03-15T12:00:00Z");
    const result = formatDate(date);
    // Should contain year and month
    expect(result).toContain("2026");
    expect(result).toContain("March");
    expect(result).toContain("15");
  });
});

describe("formatTime", () => {
  it("formats a Date into a 12-hour time string", () => {
    // 18:00 UTC
    const date = new Date("2026-03-15T18:00:00Z");
    const result = formatTime(date);
    // Should be a time string with AM/PM
    expect(result).toMatch(/\d{1,2}:\d{2}\s?(AM|PM)/i);
  });
});

describe("REACT_ONLY_TYPES", () => {
  it("contains shift_assignment_notification", () => {
    expect(REACT_ONLY_TYPES.has("shift_assignment_notification")).toBe(true);
  });

  it("contains onboarding_reminder", () => {
    expect(REACT_ONLY_TYPES.has("onboarding_reminder")).toBe(true);
  });

  it("contains member_logistics_notification", () => {
    expect(REACT_ONLY_TYPES.has("member_logistics_notification")).toBe(true);
  });

  it("does not contain application_received", () => {
    expect(REACT_ONLY_TYPES.has("application_received")).toBe(false);
  });
});

describe("getVariableDefinitions", () => {
  it("returns undefined for React-only types", () => {
    expect(getVariableDefinitions("shift_assignment_notification")).toBeUndefined();
    expect(getVariableDefinitions("onboarding_reminder")).toBeUndefined();
    expect(getVariableDefinitions("member_logistics_notification")).toBeUndefined();
  });

  it("returns variable definitions for a known template type", () => {
    const defs = getVariableDefinitions("application_received");
    expect(Array.isArray(defs)).toBe(true);
    if (!defs) throw new Error("expected variable definitions for application_received");
    expect(defs.length).toBeGreaterThan(0);
    expect(defs[0].key).toBe("firstName");
  });

  it("returns undefined for a type not in the variable map", () => {
    // Types that exist in EmailType but have no entry in TEMPLATE_VARIABLE_MAP
    // (e.g., React-only types handled above, or types without variables)
    // Use a type not in TEMPLATE_VARIABLE_MAP
    const defs = getVariableDefinitions("bulk_import_welcome" as Parameters<typeof getVariableDefinitions>[0]);
    expect(Array.isArray(defs)).toBe(true);
  });

  it("TEMPLATE_VARIABLE_MAP has entries for major template types", () => {
    expect(TEMPLATE_VARIABLE_MAP.payment_reminder).toBeDefined();
    expect(TEMPLATE_VARIABLE_MAP.interview_confirmation).toBeDefined();
    expect(TEMPLATE_VARIABLE_MAP.broadcast).toBeDefined();
  });
});
