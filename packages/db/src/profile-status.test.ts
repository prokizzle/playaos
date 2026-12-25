import { describe, expect, it } from "vitest";

import { ACTIVE_PROFILE_STATUSES, isActiveAdminProfileStatus, isActiveProfileStatus } from "./profile-status";

describe("ACTIVE_PROFILE_STATUSES", () => {
  it("is exactly approved and active", () => {
    expect(ACTIVE_PROFILE_STATUSES).toEqual(["approved", "active"]);
  });
});

describe("isActiveProfileStatus", () => {
  // Lock the predicate to the same status set that member counts and access
  // checks use. If the set drifts (e.g. someone adds "registered" to one but
  // not the other), consumer tests keep passing while production silently
  // miscounts members. This test is the tripwire.
  it.each([
    ["approved", true],
    ["active", true],
    ["applicant", false],
    ["registered", false],
    ["inactive", false],
    ["rejected", false],
    ["", false],
    ["APPROVED", false],
    ["active ", false],
  ])("%s → %s", (status, expected) => {
    expect(isActiveProfileStatus(status)).toBe(expected);
  });
});

describe("isActiveAdminProfileStatus", () => {
  // Mirrors isActiveProfileStatus — both predicates must stay in sync with
  // ACTIVE_PROFILE_STATUSES.
  it.each([
    ["approved", true],
    ["active", true],
    ["pending", false],
    ["registered", false],
    ["inactive", false],
    ["rejected", false],
    ["", false],
    ["APPROVED", false],
    ["active ", false],
  ])("%s → %s", (status, expected) => {
    expect(isActiveAdminProfileStatus(status)).toBe(expected);
  });
});
