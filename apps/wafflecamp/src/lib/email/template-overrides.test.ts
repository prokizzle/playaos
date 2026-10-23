import { describe, expect, it } from "vitest";

import { getTemplateOverride } from "./template-overrides";

describe("getTemplateOverride", () => {
  it("returns null for React-only type shift_assignment_notification", () => {
    expect(getTemplateOverride("shift_assignment_notification")).toBeNull();
  });

  it("returns null for React-only type onboarding_reminder", () => {
    expect(getTemplateOverride("onboarding_reminder")).toBeNull();
  });

  it("returns null for React-only type member_logistics_notification", () => {
    expect(getTemplateOverride("member_logistics_notification")).toBeNull();
  });

  it("returns null for a non-React-only type with no configured override", () => {
    // TEMPLATE_OVERRIDES is empty by default — all types return null
    expect(getTemplateOverride("application_received")).toBeNull();
    expect(getTemplateOverride("payment_reminder")).toBeNull();
    expect(getTemplateOverride("broadcast")).toBeNull();
  });
});
