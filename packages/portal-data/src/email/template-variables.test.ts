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
  it("formats whole dollars", () => {
    expect(formatCurrency(100)).toBe("$100.00");
  });

  it("formats cents", () => {
    expect(formatCurrency(14.95)).toBe("$14.95");
  });

  it("formats large amounts with commas", () => {
    expect(formatCurrency(1495)).toBe("$1,495.00");
  });

  it("formats zero", () => {
    expect(formatCurrency(0)).toBe("$0.00");
  });

  it("formats negative amounts", () => {
    expect(formatCurrency(-50)).toBe("-$50.00");
  });
});

describe("formatDate", () => {
  it("formats a date with weekday, month, day, and year", () => {
    // March 15, 2025 is a Saturday
    const date = new Date(2025, 2, 15);
    expect(formatDate(date)).toBe("Saturday, March 15, 2025");
  });

  it("formats another date correctly", () => {
    // January 1, 2026 is a Thursday
    const date = new Date(2026, 0, 1);
    expect(formatDate(date)).toBe("Thursday, January 1, 2026");
  });
});

describe("formatTime", () => {
  it("formats morning time", () => {
    const date = new Date(2025, 0, 1, 9, 0);
    expect(formatTime(date)).toBe("9:00 AM");
  });

  it("formats afternoon time", () => {
    const date = new Date(2025, 0, 1, 18, 0);
    expect(formatTime(date)).toBe("6:00 PM");
  });

  it("formats noon", () => {
    const date = new Date(2025, 0, 1, 12, 0);
    expect(formatTime(date)).toBe("12:00 PM");
  });

  it("formats midnight", () => {
    const date = new Date(2025, 0, 1, 0, 0);
    expect(formatTime(date)).toBe("12:00 AM");
  });
});

describe("getVariableDefinitions", () => {
  it("returns variable definitions for a known template type", () => {
    const vars = getVariableDefinitions("application_received");
    expect(vars).toBeDefined();
    expect(vars).toEqual([{ key: "firstName", type: "string", description: "Applicant's first name" }]);
  });

  it("returns undefined for React-only types", () => {
    expect(getVariableDefinitions("shift_assignment_notification")).toBeUndefined();
    expect(getVariableDefinitions("onboarding_reminder")).toBeUndefined();
    expect(getVariableDefinitions("member_logistics_notification")).toBeUndefined();
  });

  it("returns undefined for types not in the map", () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = getVariableDefinitions("nonexistent_type" as any);
    expect(result).toBeUndefined();
  });

  it("returns all expected variables for a complex template", () => {
    const vars = getVariableDefinitions("interview_confirmation");
    expect(vars).toHaveLength(8);
    const keys = vars!.map((v) => v.key);
    expect(keys).toContain("candidateName");
    expect(keys).toContain("interviewDate");
    expect(keys).toContain("isInterviewerCopy");
  });
});

describe("REACT_ONLY_TYPES", () => {
  it("contains the expected React-only email types", () => {
    expect(REACT_ONLY_TYPES.has("shift_assignment_notification")).toBe(true);
    expect(REACT_ONLY_TYPES.has("onboarding_reminder")).toBe(true);
    expect(REACT_ONLY_TYPES.has("member_logistics_notification")).toBe(true);
  });

  it("does not contain non-React-only types", () => {
    expect(REACT_ONLY_TYPES.has("application_received")).toBe(false);
  });
});

describe("TEMPLATE_VARIABLE_MAP", () => {
  it("includes variables with formatting metadata", () => {
    const paymentVars = TEMPLATE_VARIABLE_MAP.payment_confirmation;
    expect(paymentVars).toBeDefined();
    const amountVar = paymentVars!.find((v) => v.key === "amount");
    expect(amountVar?.formatting).toBe("currency");
  });

  it("includes nl2br formatting for body fields", () => {
    const broadcastVars = TEMPLATE_VARIABLE_MAP.broadcast;
    const bodyVar = broadcastVars!.find((v) => v.key === "body");
    expect(bodyVar?.formatting).toBe("nl2br");
  });
});
