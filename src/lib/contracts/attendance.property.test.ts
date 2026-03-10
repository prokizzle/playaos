import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  ATTENDANCE_RESPONSES,
  assertValidAttendanceResponse,
  hasAnsweredAttendance,
  isAttending,
  isValidAttendanceResponse,
} from "./attendance";

describe("isValidAttendanceResponse (property-based)", () => {
  it("rejects all strings not in ATTENDANCE_RESPONSES", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        fc.pre(!ATTENDANCE_RESPONSES.includes(s as (typeof ATTENDANCE_RESPONSES)[number]));
        expect(isValidAttendanceResponse(s)).toBe(false);
      }),
    );
  });

  it("accepts exactly the 3 valid values", () => {
    for (const valid of ATTENDANCE_RESPONSES) {
      expect(isValidAttendanceResponse(valid)).toBe(true);
    }
  });
});

describe("assertValidAttendanceResponse consistency (property-based)", () => {
  it("throws when isValidAttendanceResponse returns false", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        fc.pre(!ATTENDANCE_RESPONSES.includes(s as (typeof ATTENDANCE_RESPONSES)[number]));
        expect(() => assertValidAttendanceResponse(s)).toThrow();
      }),
    );
  });

  it("never throws for valid values", () => {
    fc.assert(
      fc.property(fc.constantFrom(...ATTENDANCE_RESPONSES), (valid) => {
        expect(() => assertValidAttendanceResponse(valid)).not.toThrow();
      }),
    );
  });
});

describe("hasAnsweredAttendance (property-based)", () => {
  it("always returns false for null", () => {
    expect(hasAnsweredAttendance(null)).toBe(false);
  });

  it("always returns false for undefined", () => {
    expect(hasAnsweredAttendance(undefined)).toBe(false);
  });

  it("returns true for any value in ATTENDANCE_RESPONSES", () => {
    fc.assert(
      fc.property(fc.constantFrom(...ATTENDANCE_RESPONSES), (v) => {
        expect(hasAnsweredAttendance(v)).toBe(true);
      }),
    );
  });
});

describe("isAttending (property-based)", () => {
  it("returns true only for 'attending'", () => {
    expect(isAttending("attending")).toBe(true);
  });

  it("returns false for 'not_attending'", () => {
    expect(isAttending("not_attending")).toBe(false);
  });

  it("returns false for 'undecided'", () => {
    expect(isAttending("undecided")).toBe(false);
  });

  it("returns false for null", () => {
    expect(isAttending(null)).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(isAttending(undefined)).toBe(false);
  });

  it("only one of the three valid responses returns true", () => {
    const trueCount = ATTENDANCE_RESPONSES.filter((r) => isAttending(r)).length;
    expect(trueCount).toBe(1);
  });
});

describe("Completeness property (property-based)", () => {
  it("every value passing isValidAttendanceResponse also satisfies hasAnsweredAttendance", () => {
    fc.assert(
      fc.property(fc.constantFrom(...ATTENDANCE_RESPONSES), (v) => {
        if (isValidAttendanceResponse(v)) {
          expect(hasAnsweredAttendance(v)).toBe(true);
        }
      }),
    );
  });
});
