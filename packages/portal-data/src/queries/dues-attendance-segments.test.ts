import { describe, expect, it } from "vitest";

import {
  computeAttendanceSegments,
  computeEngagementFunnel,
  type DuesAttendanceMemberRow,
} from "./dues-attendance-segments";

const row = (over: Partial<DuesAttendanceMemberRow>): DuesAttendanceMemberRow => ({
  attendanceResponse: null,
  hasPaidBaseDues: false,
  totalPaid: 0,
  ...over,
});

describe("computeAttendanceSegments", () => {
  it("returns the four segments in display order even when empty", () => {
    const segments = computeAttendanceSegments([]);
    expect(segments.map((s) => s.key)).toEqual(["attending", "undecided", "no_response", "not_attending"]);
    for (const s of segments) {
      expect(s).toMatchObject({ memberCount: 0, paidBaseDues: 0, totalCollected: 0, paymentRate: 0 });
    }
  });

  it("buckets members by attendance response, treating unknown/null as no_response", () => {
    const segments = computeAttendanceSegments([
      row({ attendanceResponse: "attending" }),
      row({ attendanceResponse: "attending" }),
      row({ attendanceResponse: "undecided" }),
      row({ attendanceResponse: "not_attending" }),
      row({ attendanceResponse: null }),
      row({ attendanceResponse: "garbage" }),
    ]);
    const byKey = Object.fromEntries(segments.map((s) => [s.key, s.memberCount]));
    expect(byKey).toEqual({ attending: 2, undecided: 1, no_response: 2, not_attending: 1 });
  });

  it("counts paid base dues, sums collected, and rounds the payment rate", () => {
    const segments = computeAttendanceSegments([
      row({ attendanceResponse: "attending", hasPaidBaseDues: true, totalPaid: "100" }),
      row({ attendanceResponse: "attending", hasPaidBaseDues: true, totalPaid: 50 }),
      row({ attendanceResponse: "attending", hasPaidBaseDues: false, totalPaid: "0" }),
    ]);
    const attending = segments.find((s) => s.key === "attending");
    expect(attending).toMatchObject({
      memberCount: 3,
      paidBaseDues: 2,
      totalCollected: 150,
      paymentRate: 67, // round(2/3 * 100)
    });
  });

  it("coerces null totalPaid to 0 without NaN", () => {
    const [attending] = computeAttendanceSegments([
      row({ attendanceResponse: "attending", hasPaidBaseDues: true, totalPaid: null }),
    ]);
    expect(attending.totalCollected).toBe(0);
    expect(attending.paymentRate).toBe(100);
  });
});

describe("computeEngagementFunnel", () => {
  it("returns zeroed funnel with safe rates for no members", () => {
    expect(computeEngagementFunnel([])).toEqual({
      totalMembers: 0,
      attending: 0,
      attendingPaidBase: 0,
      attendingRate: 0,
      attendingPaidRate: 0,
    });
  });

  it("computes attending and paid-of-attending counts and rates", () => {
    const funnel = computeEngagementFunnel([
      row({ attendanceResponse: "attending", hasPaidBaseDues: true }),
      row({ attendanceResponse: "attending", hasPaidBaseDues: false }),
      row({ attendanceResponse: "undecided", hasPaidBaseDues: true }),
      row({ attendanceResponse: "not_attending", hasPaidBaseDues: true }),
    ]);
    expect(funnel).toEqual({
      totalMembers: 4,
      attending: 2,
      attendingPaidBase: 1,
      attendingRate: 50, // 2/4
      attendingPaidRate: 50, // 1/2
    });
  });

  it("does not divide by zero when nobody is attending", () => {
    const funnel = computeEngagementFunnel([row({ attendanceResponse: "not_attending", hasPaidBaseDues: true })]);
    expect(funnel.attendingRate).toBe(0);
    expect(funnel.attendingPaidRate).toBe(0);
  });
});
