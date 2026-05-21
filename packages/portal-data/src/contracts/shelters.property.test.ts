/**
 * Property-based tests for the shelters contract module.
 *
 * These tests use fast-check to exhaustively verify invariants across the
 * full input space. For basic assertion tests, see shelters.test.ts.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { ShelterSummary, ShelterType } from "./shelters";
import {
  assertValidMapCoordinates,
  assertValidMaxOccupants,
  assertValidRvLength,
  assertValidShelterName,
  assertValidShelterType,
  calculateShelterStatistics,
  DIMENSIONED_SHELTER_TYPES,
  getJoinerAssignmentDefaults,
  getOwnerAssignmentDefaults,
  getPlacementStatus,
  hasAvailableCapacity,
  isDimensionedType,
  isPlacedOnMap,
  isRvType,
  isValidAssignmentTransition,
  isVehicleType,
  MAP_CONSTRAINTS,
  OCCUPANCY_CONSTRAINTS,
  POWERED_SHELTER_TYPES,
  RV_LENGTH_CONSTRAINTS,
  RV_SHELTER_TYPES,
  requiresPower,
  SHELTER_ASSIGNMENT_STATUSES,
  SHELTER_ASSIGNMENT_TRANSITIONS,
  SHELTER_TYPES,
  VEHICLE_SHELTER_TYPES,
} from "./shelters";

// ---------------------------------------------------------------------------
// 1. Type classification properties
// ---------------------------------------------------------------------------

describe("Shelter type classification (property-based)", () => {
  it("assertValidShelterType never throws for any type in SHELTER_TYPES", () => {
    fc.assert(
      fc.property(fc.constantFrom(...SHELTER_TYPES), (type) => {
        expect(() => assertValidShelterType(type)).not.toThrow();
      }),
    );
  });

  it("assertValidShelterType always throws for strings not in SHELTER_TYPES", () => {
    fc.assert(
      fc.property(
        fc.string().filter((s) => !(SHELTER_TYPES as readonly string[]).includes(s)),
        (invalidType) => {
          expect(() => assertValidShelterType(invalidType)).toThrow();
        },
      ),
    );
  });

  it("RV types and vehicle types are mutually exclusive sets", () => {
    fc.assert(
      fc.property(fc.constantFrom(...SHELTER_TYPES), (type) => {
        // A type cannot be both an RV type and a vehicle type
        expect(isRvType(type) && isVehicleType(type)).toBe(false);
      }),
    );
  });

  it("all RV types require power", () => {
    for (const type of RV_SHELTER_TYPES) {
      expect(requiresPower(type)).toBe(true);
    }
  });

  it("vehicle types (car/truck/van) do NOT require power", () => {
    for (const type of VEHICLE_SHELTER_TYPES) {
      expect(requiresPower(type)).toBe(false);
    }
  });

  it("isRvType returns true iff type is in RV_SHELTER_TYPES", () => {
    fc.assert(
      fc.property(fc.constantFrom(...SHELTER_TYPES), (type) => {
        expect(isRvType(type)).toBe((RV_SHELTER_TYPES as ShelterType[]).includes(type));
      }),
    );
  });

  it("isVehicleType returns true iff type is in VEHICLE_SHELTER_TYPES", () => {
    fc.assert(
      fc.property(fc.constantFrom(...SHELTER_TYPES), (type) => {
        expect(isVehicleType(type)).toBe((VEHICLE_SHELTER_TYPES as ShelterType[]).includes(type));
      }),
    );
  });

  it("isDimensionedType returns true iff type is in DIMENSIONED_SHELTER_TYPES", () => {
    fc.assert(
      fc.property(fc.constantFrom(...SHELTER_TYPES), (type) => {
        expect(isDimensionedType(type)).toBe((DIMENSIONED_SHELTER_TYPES as ShelterType[]).includes(type));
      }),
    );
  });

  it("requiresPower returns true iff type is in POWERED_SHELTER_TYPES", () => {
    fc.assert(
      fc.property(fc.constantFrom(...SHELTER_TYPES), (type) => {
        expect(requiresPower(type)).toBe((POWERED_SHELTER_TYPES as ShelterType[]).includes(type));
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// 2. Assignment status state machine properties
// ---------------------------------------------------------------------------

describe("Assignment status state machine (property-based)", () => {
  it("reflexivity: isValidAssignmentTransition(s, s) is always true", () => {
    fc.assert(
      fc.property(fc.constantFrom(...SHELTER_ASSIGNMENT_STATUSES), (status) => {
        expect(isValidAssignmentTransition(status, status)).toBe(true);
      }),
    );
  });

  it('"confirmed" is a terminal state: no transitions out', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SHELTER_ASSIGNMENT_STATUSES).filter((s) => s !== "confirmed"),
        (otherStatus) => {
          expect(isValidAssignmentTransition("confirmed", otherStatus)).toBe(false);
        },
      ),
    );
  });

  it("SHELTER_ASSIGNMENT_TRANSITIONS encodes all valid non-reflexive transitions", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SHELTER_ASSIGNMENT_STATUSES),
        fc.constantFrom(...SHELTER_ASSIGNMENT_STATUSES),
        (from, to) => {
          const expected = from === to || (SHELTER_ASSIGNMENT_TRANSITIONS[from] as string[]).includes(to);
          expect(isValidAssignmentTransition(from, to)).toBe(expected);
        },
      ),
    );
  });

  it("nothing transitions TO confirmed from confirmed (confirmed has no incoming transitions from itself non-reflexively)", () => {
    // confirmed is terminal: you can only reach it from pending or invited, never go back from it
    // Specifically: confirmed→pending, confirmed→invited, confirmed→declined are all invalid
    const nonConfirmed = SHELTER_ASSIGNMENT_STATUSES.filter((s) => s !== "confirmed");
    for (const target of nonConfirmed) {
      expect(isValidAssignmentTransition("confirmed", target)).toBe(false);
    }
  });

  it("pending cannot transition to invited or declined", () => {
    expect(isValidAssignmentTransition("pending", "invited")).toBe(false);
    expect(isValidAssignmentTransition("pending", "declined")).toBe(false);
  });

  it("declined can only transition back to invited (re-invite path)", () => {
    expect(isValidAssignmentTransition("declined", "invited")).toBe(true);
    expect(isValidAssignmentTransition("declined", "confirmed")).toBe(false);
    expect(isValidAssignmentTransition("declined", "pending")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 3. Capacity properties
// ---------------------------------------------------------------------------

describe("Capacity constraints (property-based)", () => {
  it("hasAvailableCapacity(n, n) is always false (full = no capacity)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10000 }), (n) => {
        expect(hasAvailableCapacity(n, n)).toBe(false);
      }),
    );
  });

  it("hasAvailableCapacity(n, n+1) is always true for any n >= 0", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 9999 }), (n) => {
        expect(hasAvailableCapacity(n, n + 1)).toBe(true);
      }),
    );
  });

  it("monotone: if hasAvailableCapacity(current, max) is true then hasAvailableCapacity(current-1, max) is also true", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10000 }), fc.integer({ min: 1, max: 10000 }), (current, max) => {
        if (hasAvailableCapacity(current, max)) {
          expect(hasAvailableCapacity(current - 1, max)).toBe(true);
        }
      }),
    );
  });

  it("assertValidMaxOccupants accepts all integers in [1, 20]", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: OCCUPANCY_CONSTRAINTS.minOccupants, max: OCCUPANCY_CONSTRAINTS.maxOccupants }),
        (n) => {
          expect(() => assertValidMaxOccupants(n)).not.toThrow();
        },
      ),
    );
  });

  it("assertValidMaxOccupants throws for 0", () => {
    expect(() => assertValidMaxOccupants(0)).toThrow();
  });

  it("assertValidMaxOccupants throws for negative integers", () => {
    fc.assert(
      fc.property(fc.integer({ min: -10000, max: -1 }), (n) => {
        expect(() => assertValidMaxOccupants(n)).toThrow();
      }),
    );
  });

  it("assertValidMaxOccupants throws for values > 20", () => {
    fc.assert(
      fc.property(fc.integer({ min: OCCUPANCY_CONSTRAINTS.maxOccupants + 1, max: 10000 }), (n) => {
        expect(() => assertValidMaxOccupants(n)).toThrow();
      }),
    );
  });

  it("assertValidMaxOccupants throws for non-integers", () => {
    fc.assert(
      fc.property(fc.double({ min: 1, max: 20, noNaN: true, noInteger: true }), (n) => {
        expect(() => assertValidMaxOccupants(n)).toThrow();
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// 4. RV length properties
// ---------------------------------------------------------------------------

describe("RV length constraints (property-based)", () => {
  it("assertValidRvLength accepts all integers in [10, 50]", () => {
    fc.assert(
      fc.property(fc.integer({ min: RV_LENGTH_CONSTRAINTS.min, max: RV_LENGTH_CONSTRAINTS.max }), (len) => {
        expect(() => assertValidRvLength(len)).not.toThrow();
      }),
    );
  });

  it("assertValidRvLength throws for values < 10", () => {
    fc.assert(
      fc.property(fc.integer({ min: -1000, max: RV_LENGTH_CONSTRAINTS.min - 1 }), (len) => {
        expect(() => assertValidRvLength(len)).toThrow();
      }),
    );
  });

  it("assertValidRvLength throws for values > 50", () => {
    fc.assert(
      fc.property(fc.integer({ min: RV_LENGTH_CONSTRAINTS.max + 1, max: 10000 }), (len) => {
        expect(() => assertValidRvLength(len)).toThrow();
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// 5. Map coordinate properties
// ---------------------------------------------------------------------------

describe("Map coordinates (property-based)", () => {
  it("assertValidMapCoordinates accepts all (x, y) in [0..1000] × [0..1000]", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: MAP_CONSTRAINTS.minX, max: MAP_CONSTRAINTS.maxX }),
        fc.integer({ min: MAP_CONSTRAINTS.minY, max: MAP_CONSTRAINTS.maxY }),
        (x, y) => {
          expect(() => assertValidMapCoordinates(x, y)).not.toThrow();
        },
      ),
    );
  });

  it("assertValidMapCoordinates throws when x < 0", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -10000, max: MAP_CONSTRAINTS.minX - 1 }),
        fc.integer({ min: MAP_CONSTRAINTS.minY, max: MAP_CONSTRAINTS.maxY }),
        (x, y) => {
          expect(() => assertValidMapCoordinates(x, y)).toThrow();
        },
      ),
    );
  });

  it("assertValidMapCoordinates throws when x > 1000", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: MAP_CONSTRAINTS.maxX + 1, max: 10000 }),
        fc.integer({ min: MAP_CONSTRAINTS.minY, max: MAP_CONSTRAINTS.maxY }),
        (x, y) => {
          expect(() => assertValidMapCoordinates(x, y)).toThrow();
        },
      ),
    );
  });

  it("assertValidMapCoordinates throws when y < 0", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: MAP_CONSTRAINTS.minX, max: MAP_CONSTRAINTS.maxX }),
        fc.integer({ min: -10000, max: MAP_CONSTRAINTS.minY - 1 }),
        (x, y) => {
          expect(() => assertValidMapCoordinates(x, y)).toThrow();
        },
      ),
    );
  });

  it("assertValidMapCoordinates throws when y > 1000", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: MAP_CONSTRAINTS.minX, max: MAP_CONSTRAINTS.maxX }),
        fc.integer({ min: MAP_CONSTRAINTS.maxY + 1, max: 10000 }),
        (x, y) => {
          expect(() => assertValidMapCoordinates(x, y)).toThrow();
        },
      ),
    );
  });

  it("isPlacedOnMap is true iff both x and y are non-null", () => {
    fc.assert(
      fc.property(
        fc.option(fc.integer({ min: 0, max: 1000 }), { nil: null }),
        fc.option(fc.integer({ min: 0, max: 1000 }), { nil: null }),
        (x, y) => {
          expect(isPlacedOnMap(x, y)).toBe(x !== null && y !== null);
        },
      ),
    );
  });

  it("getPlacementStatus returns 'placed' iff isPlacedOnMap is true", () => {
    fc.assert(
      fc.property(
        fc.option(fc.integer({ min: 0, max: 1000 }), { nil: null }),
        fc.option(fc.integer({ min: 0, max: 1000 }), { nil: null }),
        (x, y) => {
          const placed = isPlacedOnMap(x, y);
          expect(getPlacementStatus(x, y)).toBe(placed ? "placed" : "unplaced");
        },
      ),
    );
  });
});

// ---------------------------------------------------------------------------
// 6. Shelter name properties
// ---------------------------------------------------------------------------

describe("Shelter name constraints (property-based)", () => {
  it("assertValidShelterName(null) never throws", () => {
    expect(() => assertValidShelterName(null)).not.toThrow();
  });

  it('assertValidShelterName("") never throws', () => {
    expect(() => assertValidShelterName("")).not.toThrow();
  });

  it("assertValidShelterName never throws for strings with length <= 100", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 100 }), (name) => {
        expect(() => assertValidShelterName(name)).not.toThrow();
      }),
    );
  });

  it("assertValidShelterName always throws for strings with length > 100", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 101, maxLength: 300 }), (name) => {
        expect(() => assertValidShelterName(name)).toThrow();
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// 7. Statistics properties
// ---------------------------------------------------------------------------

const shelterSummaryArbitrary = fc.record({
  id: fc.uuid(),
  shelter_type: fc.constantFrom(...SHELTER_TYPES),
  max_occupants: fc.integer({ min: 1, max: 20 }),
  current_occupants: fc.integer({ min: 0, max: 20 }),
  rv_amperage: fc.option(fc.constantFrom(30 as const, 50 as const), { nil: null }),
}) as fc.Arbitrary<ShelterSummary>;

describe("calculateShelterStatistics (property-based)", () => {
  it("total_shelters equals shelters.length", () => {
    fc.assert(
      fc.property(fc.array(shelterSummaryArbitrary), (shelters) => {
        const stats = calculateShelterStatistics(shelters);
        expect(stats.total_shelters).toBe(shelters.length);
      }),
    );
  });

  it("total_capacity equals sum of max_occupants", () => {
    fc.assert(
      fc.property(fc.array(shelterSummaryArbitrary), (shelters) => {
        const stats = calculateShelterStatistics(shelters);
        const expected = shelters.reduce((sum, s) => sum + s.max_occupants, 0);
        expect(stats.total_capacity).toBe(expected);
      }),
    );
  });

  it("total_occupants equals sum of current_occupants", () => {
    fc.assert(
      fc.property(fc.array(shelterSummaryArbitrary), (shelters) => {
        const stats = calculateShelterStatistics(shelters);
        const expected = shelters.reduce((sum, s) => sum + s.current_occupants, 0);
        expect(stats.total_occupants).toBe(expected);
      }),
    );
  });

  it("available_spots equals total_capacity - total_occupants", () => {
    fc.assert(
      fc.property(fc.array(shelterSummaryArbitrary), (shelters) => {
        const stats = calculateShelterStatistics(shelters);
        expect(stats.available_spots).toBe(stats.total_capacity - stats.total_occupants);
      }),
    );
  });

  it("all by_type values are non-negative", () => {
    fc.assert(
      fc.property(fc.array(shelterSummaryArbitrary), (shelters) => {
        const stats = calculateShelterStatistics(shelters);
        for (const type of SHELTER_TYPES) {
          expect(stats.by_type[type]).toBeGreaterThanOrEqual(0);
        }
      }),
    );
  });

  it("sum of by_type values equals total_shelters", () => {
    fc.assert(
      fc.property(fc.array(shelterSummaryArbitrary), (shelters) => {
        const stats = calculateShelterStatistics(shelters);
        const byTypeSum = (Object.values(stats.by_type) as number[]).reduce((a, b) => a + b, 0);
        expect(byTypeSum).toBe(stats.total_shelters);
      }),
    );
  });

  it("rv_30amp_count + rv_50amp_count <= total RV shelters count", () => {
    fc.assert(
      fc.property(fc.array(shelterSummaryArbitrary), (shelters) => {
        const stats = calculateShelterStatistics(shelters);
        const totalRvShelters = shelters.filter((s) => isRvType(s.shelter_type)).length;
        expect(stats.rv_30amp_count + stats.rv_50amp_count).toBeLessThanOrEqual(totalRvShelters);
      }),
    );
  });

  it("rv_30amp_count only counts RV shelters with amperage 30", () => {
    fc.assert(
      fc.property(fc.array(shelterSummaryArbitrary), (shelters) => {
        const stats = calculateShelterStatistics(shelters);
        const expected = shelters.filter((s) => isRvType(s.shelter_type) && s.rv_amperage === 30).length;
        expect(stats.rv_30amp_count).toBe(expected);
      }),
    );
  });

  it("rv_50amp_count only counts RV shelters with amperage 50", () => {
    fc.assert(
      fc.property(fc.array(shelterSummaryArbitrary), (shelters) => {
        const stats = calculateShelterStatistics(shelters);
        const expected = shelters.filter((s) => isRvType(s.shelter_type) && s.rv_amperage === 50).length;
        expect(stats.rv_50amp_count).toBe(expected);
      }),
    );
  });

  it("empty shelter list yields all-zero statistics", () => {
    const stats = calculateShelterStatistics([]);
    expect(stats.total_shelters).toBe(0);
    expect(stats.total_capacity).toBe(0);
    expect(stats.total_occupants).toBe(0);
    expect(stats.available_spots).toBe(0);
    expect(stats.rv_30amp_count).toBe(0);
    expect(stats.rv_50amp_count).toBe(0);
    expect(stats.total_rv_amperage).toBe(0);
    for (const type of SHELTER_TYPES) {
      expect(stats.by_type[type]).toBe(0);
    }
  });
});

// ---------------------------------------------------------------------------
// 8. Defaults properties
// ---------------------------------------------------------------------------

describe("Assignment defaults (property-based)", () => {
  it("getOwnerAssignmentDefaults always returns { is_owner: true, status: 'confirmed' }", () => {
    // Call multiple times to verify determinism
    fc.assert(
      fc.property(fc.constant(null), () => {
        const defaults = getOwnerAssignmentDefaults();
        expect(defaults).toStrictEqual({ is_owner: true, status: "confirmed" });
      }),
    );
  });

  it("getJoinerAssignmentDefaults always returns { is_owner: false, status: 'pending' }", () => {
    fc.assert(
      fc.property(fc.constant(null), () => {
        const defaults = getJoinerAssignmentDefaults();
        expect(defaults).toStrictEqual({ is_owner: false, status: "pending" });
      }),
    );
  });

  it("owner defaults have is_owner true and confirmed status", () => {
    const defaults = getOwnerAssignmentDefaults();
    expect(defaults.is_owner).toBe(true);
    expect(defaults.status).toBe("confirmed");
    // confirmed is a valid assignment status
    expect((SHELTER_ASSIGNMENT_STATUSES as readonly string[]).includes(defaults.status)).toBe(true);
  });

  it("joiner defaults have is_owner false and pending status", () => {
    const defaults = getJoinerAssignmentDefaults();
    expect(defaults.is_owner).toBe(false);
    expect(defaults.status).toBe("pending");
    // pending is a valid assignment status
    expect((SHELTER_ASSIGNMENT_STATUSES as readonly string[]).includes(defaults.status)).toBe(true);
  });
});
