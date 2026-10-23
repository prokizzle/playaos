import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidSignupTransition,
  isValidSignupTransition,
  SHIFT_SIGNUP_STATUSES,
  TERMINAL_SIGNUP_STATUSES,
} from "./shift-signup";

describe("Shift Signup Status State Machine", () => {
  describe("isValidSignupTransition", () => {
    it("allows signed_up → confirmed", () => {
      expect(isValidSignupTransition("signed_up", "confirmed")).toBe(true);
    });

    it("allows signed_up → no_show", () => {
      expect(isValidSignupTransition("signed_up", "no_show")).toBe(true);
    });

    it("allows confirmed → completed", () => {
      expect(isValidSignupTransition("confirmed", "completed")).toBe(true);
    });

    it("allows confirmed → no_show", () => {
      expect(isValidSignupTransition("confirmed", "no_show")).toBe(true);
    });

    it("rejects all transitions from terminal statuses", () => {
      for (const terminal of TERMINAL_SIGNUP_STATUSES) {
        for (const next of SHIFT_SIGNUP_STATUSES) {
          expect(isValidSignupTransition(terminal, next)).toBe(false);
        }
      }
    });

    it("rejects backwards transitions", () => {
      expect(isValidSignupTransition("confirmed", "signed_up")).toBe(false);
      expect(isValidSignupTransition("completed", "confirmed")).toBe(false);
    });

    it("rejects self-transitions", () => {
      for (const status of SHIFT_SIGNUP_STATUSES) {
        expect(isValidSignupTransition(status, status)).toBe(false);
      }
    });

    it("returns false for an unknown from status (runtime guard)", () => {
      // @ts-expect-error testing the ?? false runtime fallback when from key is missing
      expect(isValidSignupTransition("unknown_status" as never, "confirmed")).toBe(false);
    });
  });

  describe("assertValidSignupTransition", () => {
    it("does not throw for valid transitions", () => {
      expect(() => assertValidSignupTransition("signed_up", "confirmed")).not.toThrow();
      expect(() => assertValidSignupTransition("confirmed", "completed")).not.toThrow();
      expect(() => assertValidSignupTransition("confirmed", "no_show")).not.toThrow();
    });

    it("throws ContractError for invalid transitions", () => {
      expect(() => assertValidSignupTransition("completed", "confirmed")).toThrow(ContractError);
      expect(() => assertValidSignupTransition("no_show", "confirmed")).toThrow(ContractError);
    });

    it("error message identifies the invalid transition", () => {
      expect(() => assertValidSignupTransition("completed", "confirmed")).toThrow("completed → confirmed");
    });
  });

  describe("TERMINAL_SIGNUP_STATUSES", () => {
    it("includes completed and no_show", () => {
      expect(TERMINAL_SIGNUP_STATUSES).toContain("completed");
      expect(TERMINAL_SIGNUP_STATUSES).toContain("no_show");
    });

    it("does not include signed_up or confirmed", () => {
      expect(TERMINAL_SIGNUP_STATUSES).not.toContain("signed_up");
      expect(TERMINAL_SIGNUP_STATUSES).not.toContain("confirmed");
    });
  });
});
