import { describe, expect, it } from "vitest";

import { calculateShelterStatistics, type ShelterSummary } from "./shelters";

describe("Shelter Statistics", () => {
  const shelters: ShelterSummary[] = [
    { id: "1", shelter_type: "rv", max_occupants: 4, current_occupants: 2, rv_amperage: 50 },
    { id: "2", shelter_type: "rv", max_occupants: 2, current_occupants: 2, rv_amperage: 30 },
    { id: "3", shelter_type: "tent", max_occupants: 2, current_occupants: 1, rv_amperage: null },
    { id: "4", shelter_type: "shiftpod", max_occupants: 3, current_occupants: 3, rv_amperage: null },
  ];

  it("calculates totals correctly", () => {
    const stats = calculateShelterStatistics(shelters);

    expect(stats.total_shelters).toBe(4);
    expect(stats.total_capacity).toBe(11);
    expect(stats.total_occupants).toBe(8);
    expect(stats.available_spots).toBe(3);
  });

  it("counts by type correctly", () => {
    const stats = calculateShelterStatistics(shelters);

    expect(stats.by_type.rv).toBe(2);
    expect(stats.by_type.tent).toBe(1);
    expect(stats.by_type.shiftpod).toBe(1);
    expect(stats.by_type.hexayurt).toBe(0);
    expect(stats.by_type.other).toBe(0);
    expect(stats.by_type.car).toBe(0);
    expect(stats.by_type.truck).toBe(0);
    expect(stats.by_type.van).toBe(0);
    expect(stats.by_type.trailer).toBe(0);
  });

  it("counts van shelters correctly", () => {
    const withVan: ShelterSummary[] = [
      ...shelters,
      { id: "5", shelter_type: "van", max_occupants: 2, current_occupants: 1, rv_amperage: null },
    ];
    const stats = calculateShelterStatistics(withVan);
    expect(stats.by_type.van).toBe(1);
    expect(stats.total_shelters).toBe(5);
  });

  it("calculates RV amperage correctly", () => {
    const stats = calculateShelterStatistics(shelters);

    expect(stats.rv_30amp_count).toBe(1);
    expect(stats.rv_50amp_count).toBe(1);
    expect(stats.total_rv_amperage).toBe(80);
  });

  it("counts trailer amperage in RV stats", () => {
    const withTrailer: ShelterSummary[] = [
      ...shelters,
      { id: "6", shelter_type: "trailer", max_occupants: 4, current_occupants: 2, rv_amperage: 30 },
    ];
    const stats = calculateShelterStatistics(withTrailer);
    expect(stats.by_type.trailer).toBe(1);
    expect(stats.rv_30amp_count).toBe(2);
    expect(stats.total_rv_amperage).toBe(110);
  });

  it("handles empty list", () => {
    const stats = calculateShelterStatistics([]);

    expect(stats.total_shelters).toBe(0);
    expect(stats.available_spots).toBe(0);
  });
});

describe("calculateShelterStatistics — RV with non-30/non-50 amperage", () => {
  it("counts total amperage for non-standard RV amperage values", () => {
    const shelters: ShelterSummary[] = [
      { id: "1", shelter_type: "rv", max_occupants: 2, current_occupants: 1, rv_amperage: 15 },
    ];
    const stats = calculateShelterStatistics(shelters);
    expect(stats.rv_30amp_count).toBe(0);
    expect(stats.rv_50amp_count).toBe(0);
    expect(stats.total_rv_amperage).toBe(15);
  });

  it("does not count amperage for RV with null amperage", () => {
    const shelters: ShelterSummary[] = [
      { id: "1", shelter_type: "rv", max_occupants: 2, current_occupants: 1, rv_amperage: null },
    ];
    const stats = calculateShelterStatistics(shelters);
    expect(stats.rv_30amp_count).toBe(0);
    expect(stats.rv_50amp_count).toBe(0);
    expect(stats.total_rv_amperage).toBe(0);
  });

  it("does not count amperage for rv_amperage 0 (falsy)", () => {
    const shelters: ShelterSummary[] = [
      { id: "1", shelter_type: "rv", max_occupants: 2, current_occupants: 1, rv_amperage: 0 },
    ];
    const stats = calculateShelterStatistics(shelters);
    expect(stats.total_rv_amperage).toBe(0);
  });
});
