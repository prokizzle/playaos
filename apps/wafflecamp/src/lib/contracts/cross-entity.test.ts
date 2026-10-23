import { describe, expect, it } from "vitest";

import { assertScholarshipPaymentConsistency } from "./cross-entity";

describe("assertScholarshipPaymentConsistency", () => {
  it("throws when scholarship is 'used' and no succeeded payment", () => {
    expect(() => assertScholarshipPaymentConsistency("used", false)).toThrow(/used.*payment|payment.*used/i);
  });

  it("does not throw when scholarship is 'used' and has a succeeded payment", () => {
    expect(() => assertScholarshipPaymentConsistency("used", true)).not.toThrow();
  });

  it("does not throw when scholarship is 'assigned' with no payment", () => {
    expect(() => assertScholarshipPaymentConsistency("assigned", false)).not.toThrow();
  });

  it("does not throw when scholarship is 'expired' with no payment", () => {
    expect(() => assertScholarshipPaymentConsistency("expired", false)).not.toThrow();
  });

  it("does not throw when scholarship is null (no scholarship)", () => {
    expect(() => assertScholarshipPaymentConsistency(null, false)).not.toThrow();
  });
});
