import { describe, expect, it } from "vitest";

import { assertValidRvAmperage } from "./dues";
import { ContractError } from "./index";
import {
  assertDimensionsIfRequired,
  assertNoRvFieldsIfNotRv,
  assertRvFieldsIfRequired,
  assertValidRvLength,
  DIMENSIONED_SHELTER_TYPES,
  RV_AMPERAGE_OPTIONS,
  RV_LENGTH_CONSTRAINTS,
  SHELTER_DIMENSION_CONSTRAINTS,
} from "./shelters";

describe("RV Specifications", () => {
  describe("assertValidRvAmperage", () => {
    it("accepts valid amperage values", () => {
      for (const amp of RV_AMPERAGE_OPTIONS) {
        expect(() => assertValidRvAmperage(amp)).not.toThrow();
      }
    });

    it("rejects invalid amperage", () => {
      expect(() => assertValidRvAmperage(20)).toThrow(ContractError);
      expect(() => assertValidRvAmperage(40)).toThrow(ContractError);
      expect(() => assertValidRvAmperage(100)).toThrow(ContractError);
    });
  });

  describe("assertValidRvLength", () => {
    it("accepts valid lengths", () => {
      expect(() => assertValidRvLength(RV_LENGTH_CONSTRAINTS.min)).not.toThrow();
      expect(() => assertValidRvLength(RV_LENGTH_CONSTRAINTS.max)).not.toThrow();
      expect(() => assertValidRvLength(25)).not.toThrow();
    });

    it("rejects lengths below minimum", () => {
      expect(() => assertValidRvLength(RV_LENGTH_CONSTRAINTS.min - 1)).toThrow(ContractError);
      expect(() => assertValidRvLength(0)).toThrow(ContractError);
    });

    it("rejects lengths above maximum", () => {
      expect(() => assertValidRvLength(RV_LENGTH_CONSTRAINTS.max + 1)).toThrow(ContractError);
      expect(() => assertValidRvLength(100)).toThrow(ContractError);
    });
  });

  describe("assertRvFieldsIfRequired", () => {
    it("requires amperage for RV shelters", () => {
      expect(() => assertRvFieldsIfRequired("rv", null, null)).toThrow(ContractError);
      expect(() => assertRvFieldsIfRequired("rv", 30, null)).toThrow(ContractError);
    });

    it("requires amperage for trailer shelters", () => {
      expect(() => assertRvFieldsIfRequired("trailer", null, null)).toThrow(ContractError);
      expect(() => assertRvFieldsIfRequired("trailer", 30, null)).toThrow(ContractError);
    });

    it("accepts valid RV fields", () => {
      expect(() => assertRvFieldsIfRequired("rv", 30, 30)).not.toThrow();
      expect(() => assertRvFieldsIfRequired("rv", null, 50)).not.toThrow();
    });

    it("accepts valid trailer fields", () => {
      expect(() => assertRvFieldsIfRequired("trailer", 25, 30)).not.toThrow();
      expect(() => assertRvFieldsIfRequired("trailer", null, 50)).not.toThrow();
    });

    it("validates RV length if provided", () => {
      expect(() => assertRvFieldsIfRequired("rv", 5, 30)).toThrow(ContractError);
    });

    it("ignores for non-RV shelters", () => {
      expect(() => assertRvFieldsIfRequired("tent", null, null)).not.toThrow();
    });
  });

  describe("assertNoRvFieldsIfNotRv", () => {
    it("allows null RV fields for non-RV", () => {
      expect(() => assertNoRvFieldsIfNotRv("tent", null, null)).not.toThrow();
      expect(() => assertNoRvFieldsIfNotRv("shiftpod", null, null)).not.toThrow();
    });

    it("rejects RV length for non-RV", () => {
      expect(() => assertNoRvFieldsIfNotRv("tent", 30, null)).toThrow(ContractError);
    });

    it("rejects RV amperage for non-RV", () => {
      expect(() => assertNoRvFieldsIfNotRv("tent", null, 30)).toThrow(ContractError);
    });

    it("allows RV fields for RV type", () => {
      expect(() => assertNoRvFieldsIfNotRv("rv", 30, 50)).not.toThrow();
    });

    it("allows RV fields for trailer type", () => {
      expect(() => assertNoRvFieldsIfNotRv("trailer", 25, 30)).not.toThrow();
    });
  });

  describe("assertDimensionsIfRequired", () => {
    it("requires dimensions for dimensioned shelter types", () => {
      for (const type of DIMENSIONED_SHELTER_TYPES) {
        expect(() => assertDimensionsIfRequired(type, null, null, null)).toThrow(ContractError);
        expect(() => assertDimensionsIfRequired(type, 10, null, null)).toThrow(ContractError);
        expect(() => assertDimensionsIfRequired(type, 10, 8, null)).toThrow(ContractError);
      }
    });

    it("accepts valid dimensions for dimensioned types", () => {
      for (const type of DIMENSIONED_SHELTER_TYPES) {
        expect(() => assertDimensionsIfRequired(type, 10, 8, 6)).not.toThrow();
      }
    });

    it("ignores dimensions for non-dimensioned types", () => {
      expect(() => assertDimensionsIfRequired("rv", null, null, null)).not.toThrow();
      expect(() => assertDimensionsIfRequired("other", null, null, null)).not.toThrow();
    });

    it("rejects dimensions below minimum", () => {
      expect(() => assertDimensionsIfRequired("tent", SHELTER_DIMENSION_CONSTRAINTS.min - 1, 8, 6)).toThrow(
        ContractError,
      );
    });

    it("rejects dimensions above maximum", () => {
      expect(() => assertDimensionsIfRequired("tent", SHELTER_DIMENSION_CONSTRAINTS.max + 1, 8, 6)).toThrow(
        ContractError,
      );
    });
  });
});

describe("assertDimensionsIfRequired — additional branches", () => {
  it("rejects undefined width for dimensioned type", () => {
    expect(() => assertDimensionsIfRequired("tent", 10, undefined, 6)).toThrow(ContractError);
  });

  it("rejects undefined height for dimensioned type", () => {
    expect(() => assertDimensionsIfRequired("tent", 10, 8, undefined)).toThrow(ContractError);
  });

  it("rejects width below minimum", () => {
    expect(() => assertDimensionsIfRequired("tent", 10, SHELTER_DIMENSION_CONSTRAINTS.min - 1, 6)).toThrow(
      ContractError,
    );
  });

  it("rejects width above maximum", () => {
    expect(() => assertDimensionsIfRequired("tent", 10, SHELTER_DIMENSION_CONSTRAINTS.max + 1, 6)).toThrow(
      ContractError,
    );
  });

  it("rejects height below minimum", () => {
    expect(() => assertDimensionsIfRequired("tent", 10, 8, SHELTER_DIMENSION_CONSTRAINTS.min - 1)).toThrow(
      ContractError,
    );
  });

  it("rejects height above maximum", () => {
    expect(() => assertDimensionsIfRequired("tent", 10, 8, SHELTER_DIMENSION_CONSTRAINTS.max + 1)).toThrow(
      ContractError,
    );
  });
});
