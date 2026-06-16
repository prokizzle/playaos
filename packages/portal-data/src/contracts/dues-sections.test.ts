import { describe, expect, it } from "vitest";

import { DUES_SECTIONS_CONTENT_KEY, resolveDuesSectionFlags } from "./dues-sections";

describe("dues sections contract", () => {
  it("exposes the sections content key", () => {
    expect(DUES_SECTIONS_CONTENT_KEY).toBe("dues_page_sections");
  });

  it("defaults missing input to all-true", () => {
    const allTrue = { rvNote: true, partnerNote: true, checkoutHelp: true, financialAssistance: true };
    expect(resolveDuesSectionFlags(undefined)).toEqual(allTrue);
    expect(resolveDuesSectionFlags({})).toEqual(allTrue);
    expect(resolveDuesSectionFlags(null)).toEqual(allTrue);
  });

  it("preserves a provided boolean while defaulting the rest", () => {
    expect(resolveDuesSectionFlags({ rvNote: false })).toEqual({
      rvNote: false,
      partnerNote: true,
      checkoutHelp: true,
      financialAssistance: true,
    });
  });

  it("coerces non-boolean values to the true default", () => {
    expect(resolveDuesSectionFlags({ checkoutHelp: "yes" }).checkoutHelp).toBe(true);
  });
});
