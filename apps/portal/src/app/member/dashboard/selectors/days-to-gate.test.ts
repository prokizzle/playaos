import { describe, expect, it } from "vitest";

import { daysToGate } from "./days-to-gate";

describe("daysToGate", () => {
  const now = new Date("2026-06-01T12:00:00Z");

  it("returns null when startedAt is missing", () => {
    expect(daysToGate(null, now)).toBeNull();
    expect(daysToGate(undefined, now)).toBeNull();
  });

  it("returns null when startedAt is in the past or now", () => {
    expect(daysToGate("2026-05-31T12:00:00Z", now)).toBeNull();
    expect(daysToGate(now, now)).toBeNull();
  });

  it("returns whole days until startedAt", () => {
    expect(daysToGate("2026-06-11T12:00:00Z", now)).toBe(10);
  });

  it("rounds up partial days", () => {
    // 10 days + 1 hour ahead → 11
    expect(daysToGate("2026-06-11T13:00:00Z", now)).toBe(11);
  });

  it("accepts Date inputs", () => {
    expect(daysToGate(new Date("2026-06-08T12:00:00Z"), now)).toBe(7);
  });
});
