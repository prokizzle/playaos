import { describe, expect, it } from "vitest";

import { hasCampYearFieldUpdates, toMainEventYearPatch } from "./update-full-helpers";

describe("hasCampYearFieldUpdates", () => {
  it("returns false when camp-year fields are missing or empty", () => {
    expect(hasCampYearFieldUpdates(undefined)).toBe(false);
    expect(hasCampYearFieldUpdates({})).toBe(false);
  });

  it("returns true when at least one camp-year field is present", () => {
    expect(hasCampYearFieldUpdates({ arrivalDate: null })).toBe(true);
  });
});

describe("toMainEventYearPatch", () => {
  it("keeps only the main-event fields the caller set, including explicit nulls", () => {
    expect(
      toMainEventYearPatch({
        arrivalDate: "2030-08-24",
        departureDate: null,
        wantsBikeRental: true,
        bikeTypePreference: "ebike",
        arrivalTime: "10:00",
        isBuildWeek: true,
        transportMode: "car",
        containerItemCount: 3,
        cookOrCleanPreference: "cook",
      }),
    ).toEqual({ arrivalDate: "2030-08-24", departureDate: null, wantsBikeRental: true, bikeTypePreference: "ebike" });
  });

  it("returns an empty patch when no main-event field was set", () => {
    expect(toMainEventYearPatch({ arrivalTime: "10:00", isStrike: false })).toEqual({});
  });

  it("keeps a null bike type and drops one the event table cannot hold", () => {
    expect(toMainEventYearPatch({ bikeTypePreference: null })).toEqual({ bikeTypePreference: null });
    expect(toMainEventYearPatch({ bikeTypePreference: "tandem" })).toEqual({});
  });
});
