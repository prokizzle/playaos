import { describe, expect, it } from "vitest";

import {
  featureKeyForPath,
  isFeatureEnabled,
  isPathAllowed,
  MEMBER_FEATURE_KEYS,
  MEMBER_FEATURES,
  memberFeatureSettingKey,
} from "./member-features";

describe("MEMBER_FEATURES registry", () => {
  it("has unique keys and never includes core routes", () => {
    expect(new Set(MEMBER_FEATURE_KEYS).size).toBe(MEMBER_FEATURE_KEYS.length);
    for (const core of ["dashboard", "profile", "settings", "onboarding"]) {
      expect(MEMBER_FEATURE_KEYS).not.toContain(core);
    }
  });

  it("every pathPrefix is under /member/", () => {
    for (const f of MEMBER_FEATURES) {
      expect(f.pathPrefix.startsWith("/member/")).toBe(true);
    }
  });
});

describe("memberFeatureSettingKey", () => {
  it("namespaces the camp_settings key", () => {
    expect(memberFeatureSettingKey("shifts")).toBe("member_feature.shifts");
  });
});

describe("featureKeyForPath", () => {
  it("maps a feature route (and its subpaths) to the feature key", () => {
    expect(featureKeyForPath("/member/shifts")).toBe("shifts");
    expect(featureKeyForPath("/member/shifts/123")).toBe("shifts");
  });

  it("returns null for core/unknown routes", () => {
    expect(featureKeyForPath("/member/dashboard")).toBeNull();
    expect(featureKeyForPath("/member/profile")).toBeNull();
    expect(featureKeyForPath("/member/settings")).toBeNull();
    expect(featureKeyForPath("/admin/anything")).toBeNull();
  });

  it("does not match a feature on a shorter-prefix collision", () => {
    // "/member/pay" must not match pay-dues; only exact prefix segments count.
    expect(featureKeyForPath("/member/pay")).toBeNull();
    expect(featureKeyForPath("/member/pay-dues")).toBe("pay-dues");
    expect(featureKeyForPath("/member/pay-rv-fees")).toBe("pay-rv-fees");
  });
});

describe("isFeatureEnabled", () => {
  it("defaults to enabled when the key is missing", () => {
    expect(isFeatureEnabled({}, "shifts")).toBe(true);
  });

  it("is disabled only when explicitly false", () => {
    expect(isFeatureEnabled({ shifts: false }, "shifts")).toBe(false);
    expect(isFeatureEnabled({ shifts: true }, "shifts")).toBe(true);
  });
});

describe("isPathAllowed", () => {
  it("allows core/unknown routes regardless of access", () => {
    expect(isPathAllowed({ shifts: false }, "/member/dashboard")).toBe(true);
  });

  it("allows enabled (or unset) features and blocks disabled ones", () => {
    expect(isPathAllowed({}, "/member/shifts")).toBe(true);
    expect(isPathAllowed({ shifts: true }, "/member/shifts")).toBe(true);
    expect(isPathAllowed({ shifts: false }, "/member/shifts")).toBe(false);
    expect(isPathAllowed({ shifts: false }, "/member/shifts/123")).toBe(false);
  });
});
