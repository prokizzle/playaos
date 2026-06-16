import { describe, expect, it } from "vitest";

import { computeOnboardingStatus } from "./onboarding-status";

const baseGate = { shelter: { requirements: [] as Array<{ id: string; status: string }> } };

describe("computeOnboardingStatus", () => {
  it("returns all-false defaults when no signals are set", () => {
    expect(computeOnboardingStatus({ gateStatuses: baseGate, hasPaidDues: false, hasShelter: false })).toEqual({
      pay_dues: false,
      pay_rv_dues: false,
      owns_rv_shelter: false,
      has_shelter: false,
    });
  });

  it("flags rv ownership when rv_fees requirement is present", () => {
    const gate = { shelter: { requirements: [{ id: "rv_fees", status: "incomplete" }] } };
    const result = computeOnboardingStatus({ gateStatuses: gate, hasPaidDues: false, hasShelter: false });
    expect(result.owns_rv_shelter).toBe(true);
    expect(result.pay_rv_dues).toBe(false);
  });

  it("flags rv dues paid when rv_fees status is complete", () => {
    const gate = { shelter: { requirements: [{ id: "rv_fees", status: "complete" }] } };
    const result = computeOnboardingStatus({ gateStatuses: gate, hasPaidDues: true, hasShelter: true });
    expect(result.owns_rv_shelter).toBe(true);
    expect(result.pay_rv_dues).toBe(true);
    expect(result.pay_dues).toBe(true);
    expect(result.has_shelter).toBe(true);
  });

  it("ignores unrelated requirements", () => {
    const gate = { shelter: { requirements: [{ id: "other", status: "complete" }] } };
    const result = computeOnboardingStatus({ gateStatuses: gate, hasPaidDues: true, hasShelter: false });
    expect(result.owns_rv_shelter).toBe(false);
    expect(result.pay_rv_dues).toBe(false);
  });
});
