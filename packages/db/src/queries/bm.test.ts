import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

import type { BmAvailability } from "./bm";
import { currentBmYear, describeAvailability } from "./bm";

describe("currentBmYear", () => {
  it("uses UTC calendar year, not local timezone", () => {
    // CI runs in UTC, where local === UTC and a boundary-instant assertion is
    // vacuous. Force the accessors apart instead: if the implementation ever
    // switches to the local-time accessor, it gets 1999 and this fails in any
    // timezone.
    const d = new Date("2027-01-01T00:30:00.000Z");
    vi.spyOn(d, "getFullYear").mockReturnValue(1999);
    expect(currentBmYear(d)).toBe(2027);
  });
});

describe("describeAvailability", () => {
  it("returns null when data is present", () => {
    expect(describeAvailability({ state: "ok" }, "event", 2026)).toBeNull();
  });

  it("explains not_published per resource noun", () => {
    const availability: BmAvailability = { state: "not_published", lastCheckedAt: null, fallback: null };
    expect(describeAvailability(availability, "event", 2026)).toContain("No 2026 events");
    expect(describeAvailability(availability, "art", 2026)).toContain("art installations");
    expect(describeAvailability(availability, "camp", 2026)).toContain("camps");
  });

  it("distinguishes sync_failing from not_published", () => {
    const failing: BmAvailability = {
      state: "sync_failing",
      lastCheckedAt: "2026-08-01T12:00:00.000Z",
      error: "timeout",
      fallback: null,
    };
    const msg = describeAvailability(failing, "event", 2026);
    expect(msg).toContain("could not refresh");
    expect(msg).not.toContain("published yet");
  });

  it("explains never_synced", () => {
    const availability: BmAvailability = { state: "never_synced", fallback: null };
    expect(describeAvailability(availability, "event", 2026)).toContain("have not fetched");
  });

  it("appends fallback year counts when available", () => {
    const availability: BmAvailability = {
      state: "not_published",
      lastCheckedAt: null,
      fallback: { year: 2025, count: 1234 },
    };
    expect(describeAvailability(availability, "event", 2026)).toContain("In 2025 there were 1,234");
  });
});
