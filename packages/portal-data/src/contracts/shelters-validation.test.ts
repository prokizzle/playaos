import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidMapCoordinates,
  assertValidMaxOccupants,
  assertValidRvLength,
  assertValidShelterData,
  assertValidShelterName,
  assertValidShelterType,
  assertValidShelterUpdate,
  SHELTER_NAME_CONSTRAINTS,
} from "./shelters";

describe("Shelter Validation — additional branches", () => {
  describe("assertValidShelterUpdate — null name", () => {
    it("accepts null name for update", () => {
      expect(() => assertValidShelterUpdate("rv", { name: null })).not.toThrow();
    });
  });

  describe("assertValidShelterUpdate — RV null amperage/length", () => {
    it("skips validation when rv_amperage is null in update", () => {
      expect(() => assertValidShelterUpdate("rv", { rv_amperage: null })).not.toThrow();
    });

    it("skips validation when rv_length_ft is null in update", () => {
      expect(() => assertValidShelterUpdate("rv", { rv_length_ft: null })).not.toThrow();
    });

    it("skips validation when rv_amperage is undefined in update", () => {
      expect(() => assertValidShelterUpdate("rv", {})).not.toThrow();
    });
  });

  describe("assertValidShelterUpdate — non-RV type does not validate RV fields", () => {
    it("skips RV amperage validation for tent type", () => {
      // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
      expect(() => assertValidShelterUpdate("tent", { rv_amperage: 99 } as any)).not.toThrow();
    });
  });

  describe("assertValidShelterUpdate — non-dimensioned type skips dimension validation", () => {
    it("skips dimension checks for rv type", () => {
      expect(() =>
        assertValidShelterUpdate("rv", {
          shelter_length_ft: 10,
          shelter_width_ft: 8,
          shelter_height_ft: 6,
        }),
      ).not.toThrow();
    });

    it("skips dimension checks for other type", () => {
      expect(() =>
        assertValidShelterUpdate("other", {
          shelter_length_ft: 10,
        }),
      ).not.toThrow();
    });
  });

  describe("assertValidShelterUpdate — 'other' type does not check description when not provided", () => {
    it("accepts 'other' update without shelter_description field", () => {
      expect(() => assertValidShelterUpdate("other", { name: "Updated" })).not.toThrow();
    });
  });

  describe("assertValidShelterUpdate — non-'other' type skips description check", () => {
    it("does not enforce description for tent update", () => {
      expect(() =>
        assertValidShelterUpdate("tent", {
          shelter_description: "",
        }),
      ).not.toThrow();
    });
  });
});

describe("Shelter Validation", () => {
  describe("assertValidShelterName", () => {
    it("accepts valid names", () => {
      expect(() => assertValidShelterName("My Shelter")).not.toThrow();
      expect(() => assertValidShelterName(null)).not.toThrow();
      expect(() => assertValidShelterName("")).not.toThrow();
    });

    it("rejects names exceeding max length", () => {
      expect(() => assertValidShelterName("x".repeat(SHELTER_NAME_CONSTRAINTS.maxLength + 1))).toThrow(ContractError);
    });
  });

  describe("assertValidShelterData", () => {
    it("accepts valid RV data", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "rv",
          name: "My RV",
          max_occupants: 4,
          rv_length_ft: 30,
          rv_amperage: 50,
        }),
      ).not.toThrow();
    });

    it("accepts valid tent data", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "tent",
          max_occupants: 2,
          shelter_length_ft: 10,
          shelter_width_ft: 8,
          shelter_height_ft: 5,
        }),
      ).not.toThrow();
    });

    it("accepts valid trailer data", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "trailer",
          name: "My Travel Trailer",
          max_occupants: 4,
          rv_length_ft: 25,
          rv_amperage: 30,
        }),
      ).not.toThrow();
    });

    it("rejects trailer without amperage", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "trailer",
          max_occupants: 2,
          rv_amperage: null,
        }),
      ).toThrow(ContractError);
    });

    it("rejects RV without amperage", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "rv",
          max_occupants: 2,
          rv_amperage: null,
        }),
      ).toThrow(ContractError);
    });

    it("accepts valid 'other' data with description", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "other",
          max_occupants: 2,
          shelter_description: "Custom geodesic dome",
        }),
      ).not.toThrow();
    });

    it("rejects 'other' without description", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "other",
          max_occupants: 2,
          shelter_description: null,
        }),
      ).toThrow(ContractError);
    });

    it("rejects 'other' with empty description", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "other",
          max_occupants: 2,
          shelter_description: "",
        }),
      ).toThrow(ContractError);
    });

    it("accepts car with dimensions", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "car",
          max_occupants: 1,
          shelter_length_ft: 15,
          shelter_width_ft: 6,
          shelter_height_ft: 5,
        }),
      ).not.toThrow();
    });

    it("accepts truck without description", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "truck",
          max_occupants: 1,
          shelter_length_ft: 20,
          shelter_width_ft: 7,
          shelter_height_ft: 6,
        }),
      ).not.toThrow();
    });

    it("accepts van with dimensions", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "van",
          max_occupants: 2,
          shelter_length_ft: 18,
          shelter_width_ft: 7,
          shelter_height_ft: 7,
        }),
      ).not.toThrow();
    });

    it("rejects van without dimensions", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "van",
          max_occupants: 2,
        }),
      ).toThrow(ContractError);
    });

    it("accepts tent with dimensions", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "tent",
          max_occupants: 2,
          shelter_length_ft: 10,
          shelter_width_ft: 8,
          shelter_height_ft: 5,
        }),
      ).not.toThrow();
    });

    it("rejects tent without dimensions", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "tent",
          max_occupants: 2,
        }),
      ).toThrow(ContractError);
    });
  });

  describe("assertValidShelterUpdate", () => {
    it("accepts valid RV update", () => {
      expect(() =>
        assertValidShelterUpdate("rv", {
          name: "Updated RV",
          rv_amperage: 50,
          rv_length_ft: 30,
        }),
      ).not.toThrow();
    });

    it("accepts valid trailer update", () => {
      expect(() =>
        assertValidShelterUpdate("trailer", {
          name: "Updated Trailer",
          rv_amperage: 30,
          rv_length_ft: 25,
        }),
      ).not.toThrow();
    });

    it("accepts partial update (name only)", () => {
      expect(() => assertValidShelterUpdate("rv", { name: "New Name" })).not.toThrow();
    });

    it("accepts empty update (no fields)", () => {
      expect(() => assertValidShelterUpdate("tent", {})).not.toThrow();
    });

    it("validates max_occupants when provided", () => {
      expect(() => assertValidShelterUpdate("tent", { max_occupants: 0 })).toThrow(ContractError);
    });

    it("accepts valid tent with dimensions", () => {
      expect(() =>
        assertValidShelterUpdate("tent", {
          shelter_length_ft: 10,
          shelter_width_ft: 8,
          shelter_height_ft: 5,
        }),
      ).not.toThrow();
    });

    it("accepts partial dimensions for dimensioned types (only validates when all three are present)", () => {
      // Partial updates are legitimate — a user changing only the length
      // should not need to re-supply width and height.
      expect(() =>
        assertValidShelterUpdate("tent", {
          shelter_length_ft: 10,
          // width and height intentionally omitted
        }),
      ).not.toThrow();
    });

    it("accepts vehicle update with power/pumping", () => {
      expect(() =>
        assertValidShelterUpdate("van", {
          shelter_length_ft: 18,
          shelter_width_ft: 7,
          shelter_height_ft: 7,
          needs_power: true,
          needs_pumping: false,
        }),
      ).not.toThrow();
    });

    it("accepts 'other' with description", () => {
      expect(() =>
        assertValidShelterUpdate("other", {
          shelter_description: "Custom geodesic dome",
        }),
      ).not.toThrow();
    });

    it("rejects 'other' with empty description", () => {
      expect(() =>
        assertValidShelterUpdate("other", {
          shelter_description: "",
        }),
      ).toThrow(ContractError);
    });

    it("validates RV amperage value", () => {
      expect(() => assertValidShelterUpdate("rv", { rv_amperage: 99 })).toThrow(ContractError);
    });

    it("validates RV length range", () => {
      expect(() => assertValidShelterUpdate("rv", { rv_length_ft: 5 })).toThrow(ContractError);
    });

    it("validates shelter name length", () => {
      expect(() => assertValidShelterUpdate("tent", { name: "x".repeat(101) })).toThrow(ContractError);
    });

    it("rejects dimension out of range", () => {
      expect(() =>
        assertValidShelterUpdate("car", {
          shelter_length_ft: 0,
          shelter_width_ft: 5,
          shelter_height_ft: 5,
        }),
      ).toThrow(ContractError);
    });
  });
});

describe("assertShelterDescriptionIfOther — undefined description", () => {
  it("rejects undefined description for 'other' type", () => {
    expect(() =>
      assertValidShelterData({
        shelter_type: "other",
        max_occupants: 2,
        // shelter_description intentionally absent
      }),
    ).toThrow(ContractError);
  });
});

describe("error message snapshots", () => {
  it("assertValidShelterType message format", () => {
    expect(() => assertValidShelterType("motorhome")).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): Invalid shelter type: motorhome. Must be one of: rv, shiftpod, tent, hexayurt, other, car, truck, van, trailer]`,
    );
  });

  it("assertValidMaxOccupants zero occupants message format", () => {
    expect(() => assertValidMaxOccupants(0)).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): Max occupants must be at least 1]`,
    );
  });

  it("assertValidMaxOccupants exceeds max message format", () => {
    expect(() => assertValidMaxOccupants(21)).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): Max occupants cannot exceed 20]`,
    );
  });

  it("assertValidRvLength too short message format", () => {
    expect(() => assertValidRvLength(5)).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): RV length must be between 10 and 50 feet]`,
    );
  });

  it("assertValidRvLength too long message format", () => {
    expect(() => assertValidRvLength(60)).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): RV length must be between 10 and 50 feet]`,
    );
  });

  it("assertValidMapCoordinates negative x message format", () => {
    expect(() => assertValidMapCoordinates(-1, 0)).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): Map X coordinate must be between 0 and 1000]`,
    );
  });

  it("assertValidShelterName too long message format", () => {
    expect(() => assertValidShelterName("x".repeat(101))).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): Shelter name is too long (max 100 characters)]`,
    );
  });
});
