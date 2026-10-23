import { describe, expect, it } from "vitest";

import {
  buildTravelValidationInput,
  deriveTransportPanelVisibility,
  generateDateOptions,
  shiftDate,
  shouldShowAirTravelNotice,
  shouldShowTravelWarnings,
} from "./arrival-departure-section.selectors";

describe("arrival-departure selectors", () => {
  it("derives travel validation input from form values and event dates", () => {
    const result = buildTravelValidationInput(
      {
        arrival_date: "2026-08-20",
        departure_date: "2026-09-04",
      },
      { burnWeekStart: "2026-08-24", burnWeekEnd: "2026-09-01" },
      true,
      false,
    );

    expect(result).toEqual({
      arrivesInBuildWeek: true,
      departsDuringStrike: true,
      isBuildWeek: true,
      isStrike: false,
    });
  });

  it("handles empty travel dates", () => {
    const result = buildTravelValidationInput(
      { arrival_date: "", departure_date: "" },
      { burnWeekStart: "2026-08-24", burnWeekEnd: "2026-09-01" },
      false,
      false,
    );

    expect(result.arrivesInBuildWeek).toBe(false);
    expect(result.departsDuringStrike).toBe(false);
  });

  it("returns panel visibility booleans from transport mode selection", () => {
    expect(deriveTransportPanelVisibility("burner_bus", "private_plane")).toEqual({
      arrivalBurnerBus: true,
      arrivalBurnerAir: false,
      arrivalPrivatePlane: false,
      departureBurnerBus: false,
      departureBurnerAir: false,
      departurePrivatePlane: true,
    });
  });

  it("only shows warnings when warnings array is non-empty", () => {
    expect(shouldShowTravelWarnings([])).toBe(false);
    expect(shouldShowTravelWarnings(["warning"])).toBe(true);
  });

  it("shifts iso dates by day offsets", () => {
    expect(shiftDate("2026-08-24", -1)).toBe("2026-08-23");
    expect(shiftDate("2026-08-24", 2)).toBe("2026-08-26");
  });

  it("generates inclusive date options", () => {
    const options = generateDateOptions("2026-08-24", "2026-08-26");
    expect(options.map((option) => option.value)).toEqual(["2026-08-24", "2026-08-25", "2026-08-26"]);
  });

  it("shows air-travel notice only for air travel modes", () => {
    expect(shouldShowAirTravelNotice("burner_air")).toBe(true);
    expect(shouldShowAirTravelNotice("private_plane")).toBe(true);
    expect(shouldShowAirTravelNotice("rv")).toBe(false);
  });
});
