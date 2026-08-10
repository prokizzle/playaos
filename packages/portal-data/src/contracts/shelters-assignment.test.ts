import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidAssignmentStatus,
  assertValidAssignmentTransition,
  isAwaitingResponse,
  isConfirmed,
  isDeclined,
  isInvited,
  isPendingApproval,
  isValidAssignmentTransition,
  SHELTER_ASSIGNMENT_STATUSES,
} from "./shelters";

describe("Shelter Assignment Status State Machine", () => {
  describe("assertValidAssignmentStatus", () => {
    it("accepts valid statuses", () => {
      for (const status of SHELTER_ASSIGNMENT_STATUSES) {
        expect(() => assertValidAssignmentStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid status", () => {
      expect(() => assertValidAssignmentStatus("approved")).toThrow(ContractError);
      expect(() => assertValidAssignmentStatus("unknown")).toThrow(ContractError);
    });
  });

  describe("isValidAssignmentTransition", () => {
    it("allows pending to confirmed", () => {
      expect(isValidAssignmentTransition("pending", "confirmed")).toBe(true);
    });

    it("allows invited to confirmed", () => {
      expect(isValidAssignmentTransition("invited", "confirmed")).toBe(true);
    });

    it("allows invited to declined", () => {
      expect(isValidAssignmentTransition("invited", "declined")).toBe(true);
    });

    it("allows declined to invited (re-invite)", () => {
      expect(isValidAssignmentTransition("declined", "invited")).toBe(true);
    });

    it("disallows confirmed to pending", () => {
      expect(isValidAssignmentTransition("confirmed", "pending")).toBe(false);
    });

    it("disallows pending to declined", () => {
      expect(isValidAssignmentTransition("pending", "declined")).toBe(false);
    });

    it("allows same-status transitions", () => {
      expect(isValidAssignmentTransition("pending", "pending")).toBe(true);
      expect(isValidAssignmentTransition("confirmed", "confirmed")).toBe(true);
      expect(isValidAssignmentTransition("invited", "invited")).toBe(true);
      expect(isValidAssignmentTransition("declined", "declined")).toBe(true);
    });
  });

  describe("assertValidAssignmentTransition", () => {
    it("allows valid transitions", () => {
      expect(() => assertValidAssignmentTransition("pending", "confirmed")).not.toThrow();
      expect(() => assertValidAssignmentTransition("invited", "confirmed")).not.toThrow();
      expect(() => assertValidAssignmentTransition("invited", "declined")).not.toThrow();
      expect(() => assertValidAssignmentTransition("declined", "invited")).not.toThrow();
    });

    it("allows creation in any valid status", () => {
      expect(() => assertValidAssignmentTransition(null, "pending")).not.toThrow();
      expect(() => assertValidAssignmentTransition(null, "confirmed")).not.toThrow();
      expect(() => assertValidAssignmentTransition(null, "invited")).not.toThrow();
      expect(() => assertValidAssignmentTransition(null, "declined")).not.toThrow();
    });

    it("rejects invalid transitions", () => {
      expect(() => assertValidAssignmentTransition("confirmed", "pending")).toThrow(ContractError);
      expect(() => assertValidAssignmentTransition("pending", "declined")).toThrow(ContractError);
    });
  });

  describe("status helpers", () => {
    it("isPendingApproval", () => {
      expect(isPendingApproval("pending")).toBe(true);
      expect(isPendingApproval("confirmed")).toBe(false);
    });

    it("isConfirmed", () => {
      expect(isConfirmed("confirmed")).toBe(true);
      expect(isConfirmed("pending")).toBe(false);
    });

    it("isInvited", () => {
      expect(isInvited("invited")).toBe(true);
      expect(isInvited("pending")).toBe(false);
    });

    it("isDeclined", () => {
      expect(isDeclined("declined")).toBe(true);
      expect(isDeclined("confirmed")).toBe(false);
    });

    it("isAwaitingResponse", () => {
      expect(isAwaitingResponse("pending")).toBe(true);
      expect(isAwaitingResponse("invited")).toBe(true);
      expect(isAwaitingResponse("confirmed")).toBe(false);
      expect(isAwaitingResponse("declined")).toBe(false);
    });
  });
});

describe("assertValidAssignmentTransition — null with invalid status", () => {
  it("throws when from is null and to is invalid", () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    expect(() => assertValidAssignmentTransition(null, "invalid_status" as any)).toThrow(ContractError);
  });
});
