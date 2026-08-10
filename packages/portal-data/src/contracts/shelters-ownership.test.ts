import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertCanCreateShelter,
  assertIsNotOwner,
  assertIsOwner,
  getJoinerAssignmentDefaults,
  getOwnerAssignmentDefaults,
} from "./shelters";

describe("Ownership Rules", () => {
  describe("assertCanCreateShelter", () => {
    it("allows creation when no existing shelter", () => {
      expect(() => assertCanCreateShelter(null)).not.toThrow();
    });

    it("rejects when shelter exists", () => {
      expect(() =>
        assertCanCreateShelter({
          shelterId: "123",
          ownerId: "456",
          year: 2025,
        }),
      ).toThrow(ContractError);
    });
  });

  describe("assertIsOwner", () => {
    it("passes when user is owner", () => {
      expect(() => assertIsOwner("user-123", "user-123")).not.toThrow();
    });

    it("throws when user is not owner", () => {
      expect(() => assertIsOwner("user-123", "user-456")).toThrow(ContractError);
    });
  });

  describe("assertIsNotOwner", () => {
    it("passes when user is not owner", () => {
      expect(() => assertIsNotOwner(false)).not.toThrow();
    });

    it("throws when user is owner", () => {
      expect(() => assertIsNotOwner(true)).toThrow(ContractError);
    });
  });

  describe("assignment defaults", () => {
    it("owner defaults", () => {
      const defaults = getOwnerAssignmentDefaults();
      expect(defaults.is_owner).toBe(true);
      expect(defaults.status).toBe("confirmed");
    });

    it("joiner defaults", () => {
      const defaults = getJoinerAssignmentDefaults();
      expect(defaults.is_owner).toBe(false);
      expect(defaults.status).toBe("pending");
    });
  });
});
