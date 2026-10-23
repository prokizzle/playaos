import { describe, expect, it } from "vitest";

import { adminWantsShiftCoverageAlerts, mergeAdminNotificationPrefs } from "./admin-notification-prefs";

describe("mergeAdminNotificationPrefs", () => {
  it("defaults shiftCoverageAlerts to false when absent or null prefs", () => {
    expect(mergeAdminNotificationPrefs(null).shiftCoverageAlerts).toBe(false);
    expect(mergeAdminNotificationPrefs(undefined).shiftCoverageAlerts).toBe(false);
    expect(mergeAdminNotificationPrefs({}).shiftCoverageAlerts).toBe(false);
    expect(mergeAdminNotificationPrefs({}).logistics).toBe(false);
    expect(
      mergeAdminNotificationPrefs({ applications: true, payments: false, shifts: true, logistics: true }),
    ).toMatchObject({ shiftCoverageAlerts: false });
  });

  it("preserves explicit shiftCoverageAlerts when true", () => {
    expect(mergeAdminNotificationPrefs({ shiftCoverageAlerts: true }).shiftCoverageAlerts).toBe(true);
  });

  it("fills classic keys with defaults when missing", () => {
    expect(mergeAdminNotificationPrefs({ shiftCoverageAlerts: true })).toEqual({
      applications: true,
      payments: true,
      shifts: true,
      logistics: false,
      shiftCoverageAlerts: true,
    });
  });

  it("ignores unknown keys but keeps booleans valid", () => {
    expect(
      mergeAdminNotificationPrefs({
        applications: 1 as unknown as boolean,
        shiftCoverageAlerts: true,
      }),
    ).toEqual({
      applications: true,
      payments: true,
      shifts: true,
      logistics: false,
      shiftCoverageAlerts: true,
    });
    // `applications` was a non-boolean value, so it falls back to the default `true`.
  });
});

describe("adminWantsShiftCoverageAlerts", () => {
  it("is false unless explicitly opted in", () => {
    expect(adminWantsShiftCoverageAlerts({})).toBe(false);
    expect(adminWantsShiftCoverageAlerts({ shiftCoverageAlerts: false })).toBe(false);
    expect(adminWantsShiftCoverageAlerts({ shiftCoverageAlerts: true })).toBe(true);
  });
});
