import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidPodData,
  assertValidPodDescription,
  assertValidPodName,
  POD_DESCRIPTION_CONSTRAINTS,
  POD_NAME_CONSTRAINTS,
} from "./shelters";

describe("Pod Rules", () => {
  describe("assertValidPodName", () => {
    it("accepts a valid pod name", () => {
      expect(() => assertValidPodName("Thunder Village")).not.toThrow();
    });

    it("accepts a single character name", () => {
      expect(() => assertValidPodName("A")).not.toThrow();
    });

    it("accepts a name at the max length boundary", () => {
      expect(() => assertValidPodName("x".repeat(POD_NAME_CONSTRAINTS.maxLength))).not.toThrow();
    });

    it("rejects an empty string (blank whitespace)", () => {
      expect(() => assertValidPodName("   ")).toThrow(ContractError);
    });

    it("rejects an empty string", () => {
      expect(() => assertValidPodName("")).toThrow(ContractError);
    });

    it("rejects a name exceeding max length", () => {
      expect(() => assertValidPodName("x".repeat(POD_NAME_CONSTRAINTS.maxLength + 1))).toThrow(ContractError);
    });
  });

  describe("assertValidPodDescription", () => {
    it("accepts a valid description", () => {
      expect(() => assertValidPodDescription("A great pod with friendly people")).not.toThrow();
    });

    it("accepts null description", () => {
      expect(() => assertValidPodDescription(null)).not.toThrow();
    });

    it("accepts empty string description", () => {
      expect(() => assertValidPodDescription("")).not.toThrow();
    });

    it("accepts description at max length boundary", () => {
      expect(() => assertValidPodDescription("x".repeat(POD_DESCRIPTION_CONSTRAINTS.maxLength))).not.toThrow();
    });

    it("rejects description exceeding max length", () => {
      expect(() => assertValidPodDescription("x".repeat(POD_DESCRIPTION_CONSTRAINTS.maxLength + 1))).toThrow(
        ContractError,
      );
    });
  });

  describe("assertValidPodData", () => {
    it("accepts valid pod data with description", () => {
      expect(() =>
        assertValidPodData({
          name: "Thunder Village",
          description: "A welcoming community pod",
          year: 2025,
        }),
      ).not.toThrow();
    });

    it("accepts valid pod data without description", () => {
      expect(() =>
        assertValidPodData({
          name: "Lightning Camp",
          year: 2024,
        }),
      ).not.toThrow();
    });

    it("accepts valid pod data with null description", () => {
      expect(() =>
        assertValidPodData({
          name: "Desert Rose",
          description: null,
          year: 2023,
        }),
      ).not.toThrow();
    });

    it("rejects pod data with empty name", () => {
      expect(() =>
        assertValidPodData({
          name: "",
          year: 2025,
        }),
      ).toThrow(ContractError);
    });

    it("rejects pod data with description too long", () => {
      expect(() =>
        assertValidPodData({
          name: "My Pod",
          description: "x".repeat(POD_DESCRIPTION_CONSTRAINTS.maxLength + 1),
          year: 2025,
        }),
      ).toThrow(ContractError);
    });

    it("rejects year below minimum", () => {
      expect(() =>
        assertValidPodData({
          name: "My Pod",
          year: 2019,
        }),
      ).toThrow(ContractError);
    });

    it("rejects year above maximum", () => {
      expect(() =>
        assertValidPodData({
          name: "My Pod",
          year: 2101,
        }),
      ).toThrow(ContractError);
    });

    it("accepts boundary year 2020", () => {
      expect(() =>
        assertValidPodData({
          name: "My Pod",
          year: 2020,
        }),
      ).not.toThrow();
    });

    it("accepts boundary year 2100", () => {
      expect(() =>
        assertValidPodData({
          name: "My Pod",
          year: 2100,
        }),
      ).not.toThrow();
    });
  });
});
