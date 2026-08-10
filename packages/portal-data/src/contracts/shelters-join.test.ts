import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import { assertCanApproveJoinRequest, assertCanJoinShelter, assertCanLeaveShelter } from "./shelters";

describe("Join Request Rules", () => {
  describe("assertCanJoinShelter", () => {
    it("allows join when all conditions met", () => {
      expect(() =>
        assertCanJoinShelter({
          shelterId: "123e4567-e89b-12d3-a456-426614174000",
          userId: "123e4567-e89b-12d3-a456-426614174001",
          currentOccupants: 2,
          maxOccupants: 4,
          existingAssignment: null,
        }),
      ).not.toThrow();
    });

    it("rejects when at capacity", () => {
      expect(() =>
        assertCanJoinShelter({
          shelterId: "123e4567-e89b-12d3-a456-426614174000",
          userId: "123e4567-e89b-12d3-a456-426614174001",
          currentOccupants: 4,
          maxOccupants: 4,
          existingAssignment: null,
        }),
      ).toThrow(ContractError);
    });

    it("rejects when already assigned", () => {
      expect(() =>
        assertCanJoinShelter({
          shelterId: "123e4567-e89b-12d3-a456-426614174000",
          userId: "123e4567-e89b-12d3-a456-426614174001",
          currentOccupants: 2,
          maxOccupants: 4,
          existingAssignment: { id: "assign-1", status: "confirmed" },
        }),
      ).toThrow(ContractError);
    });

    it("rejects when pending request exists", () => {
      expect(() =>
        assertCanJoinShelter({
          shelterId: "123e4567-e89b-12d3-a456-426614174000",
          userId: "123e4567-e89b-12d3-a456-426614174001",
          currentOccupants: 2,
          maxOccupants: 4,
          existingAssignment: { id: "assign-1", status: "pending" },
        }),
      ).toThrow(/pending join request/);
    });
  });

  describe("assertCanApproveJoinRequest", () => {
    it("allows approving pending assignment", () => {
      expect(() => assertCanApproveJoinRequest({ status: "pending", is_owner: false })).not.toThrow();
    });

    it("rejects approving null assignment", () => {
      expect(() => assertCanApproveJoinRequest(null)).toThrow(ContractError);
    });

    it("rejects approving owner assignment", () => {
      expect(() => assertCanApproveJoinRequest({ status: "pending", is_owner: true })).toThrow(ContractError);
    });

    it("rejects approving already confirmed", () => {
      expect(() => assertCanApproveJoinRequest({ status: "confirmed", is_owner: false })).toThrow(ContractError);
    });
  });

  describe("assertCanLeaveShelter", () => {
    it("allows non-owner to leave", () => {
      expect(() => assertCanLeaveShelter({ is_owner: false, user_id: "user-1" }, "user-1")).not.toThrow();
    });

    it("rejects null assignment", () => {
      expect(() => assertCanLeaveShelter(null, "user-1")).toThrow(ContractError);
    });

    it("rejects owner leaving", () => {
      expect(() => assertCanLeaveShelter({ is_owner: true, user_id: "user-1" }, "user-1")).toThrow(ContractError);
    });

    it("rejects leaving someone else's assignment", () => {
      expect(() => assertCanLeaveShelter({ is_owner: false, user_id: "user-1" }, "user-2")).toThrow(ContractError);
    });
  });
});
