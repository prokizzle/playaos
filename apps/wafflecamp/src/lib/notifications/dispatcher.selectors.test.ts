import { describe, expect, it } from "vitest";

import {
  deriveFirstName,
  formatCurrencyAmount,
  getPlatformLabel,
  shouldSendPaymentNudgePush,
} from "./dispatcher.selectors";

describe("dispatcher selectors", () => {
  it("maps known platforms and falls back to source value", () => {
    expect(getPlatformLabel("whatsapp")).toBe("WhatsApp");
    expect(getPlatformLabel("matrix")).toBe("matrix");
  });

  it("only sends payment nudge push when push user id exists", () => {
    expect(shouldSendPaymentNudgePush("u1")).toBe(true);
    expect(shouldSendPaymentNudgePush(null)).toBe(false);
    expect(shouldSendPaymentNudgePush("")).toBe(false);
    expect(shouldSendPaymentNudgePush(undefined)).toBe(false);
  });

  it("derives first names with fallback", () => {
    expect(deriveFirstName("Taylor Swift", "Camper")).toBe("Taylor");
    expect(deriveFirstName(null, "Camper")).toBe("Camper");
  });

  it("trims leading whitespace before splitting", () => {
    expect(deriveFirstName("  Alex Smith", "Camper")).toBe("Alex");
  });

  it("collapses multiple internal spaces", () => {
    expect(deriveFirstName("Taylor   Swift", "Camper")).toBe("Taylor");
  });

  it("falls back when name is only whitespace", () => {
    expect(deriveFirstName("   ", "Camper")).toBe("Camper");
  });

  it("formats currency amounts with two decimals", () => {
    expect(formatCurrencyAmount(12)).toBe("12.00");
    expect(formatCurrencyAmount(12.345)).toBe("12.35");
  });
});
