import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertDueDateValid,
  assertPaidPaymentHasDate,
  assertValidBudgetCategory,
  assertValidServiceType,
  assertValidVendorPaymentAmount,
  assertValidVendorPaymentStatus,
  assertValidVendorPaymentTransition,
  assertVendorPaymentNotTerminal,
  BUDGET_CATEGORIES,
  calculateBudgetVariance,
  canCancelVendorPayment,
  canMarkVendorPaymentPaid,
  getNextVendorPaymentStatuses,
  isOverBudget,
  isValidVendorPaymentTransition,
  shouldBeOverdue,
  VENDOR_PAYMENT_STATUSES,
  VENDOR_SERVICE_TYPES,
  VENDOR_TERMINAL_STATUSES,
} from "./vendor-payments";

describe("Vendor Payment State Machine", () => {
  describe("isValidVendorPaymentTransition", () => {
    it("allows pending → paid", () => {
      expect(isValidVendorPaymentTransition("pending", "paid")).toBe(true);
    });

    it("allows pending → overdue", () => {
      expect(isValidVendorPaymentTransition("pending", "overdue")).toBe(true);
    });

    it("allows pending → cancelled", () => {
      expect(isValidVendorPaymentTransition("pending", "cancelled")).toBe(true);
    });

    it("allows overdue → paid (late payment)", () => {
      expect(isValidVendorPaymentTransition("overdue", "paid")).toBe(true);
    });

    it("allows overdue → cancelled", () => {
      expect(isValidVendorPaymentTransition("overdue", "cancelled")).toBe(true);
    });

    it("rejects transitions from paid (terminal)", () => {
      expect(isValidVendorPaymentTransition("paid", "pending")).toBe(false);
      expect(isValidVendorPaymentTransition("paid", "cancelled")).toBe(false);
    });

    it("rejects transitions from cancelled (terminal)", () => {
      expect(isValidVendorPaymentTransition("cancelled", "pending")).toBe(false);
      expect(isValidVendorPaymentTransition("cancelled", "paid")).toBe(false);
    });

    it("rejects backwards transitions", () => {
      expect(isValidVendorPaymentTransition("overdue", "pending")).toBe(false);
    });
  });

  describe("assertValidVendorPaymentTransition", () => {
    it("does not throw for valid transitions", () => {
      expect(() => assertValidVendorPaymentTransition("pending", "paid")).not.toThrow();
      expect(() => assertValidVendorPaymentTransition("overdue", "paid")).not.toThrow();
    });

    it("allows any transition from null (new record)", () => {
      expect(() => assertValidVendorPaymentTransition(null, "pending")).not.toThrow();
    });

    it("throws ContractError for invalid transitions", () => {
      expect(() => assertValidVendorPaymentTransition("paid", "pending")).toThrow(ContractError);
    });

    it("includes helpful error message", () => {
      try {
        assertValidVendorPaymentTransition("paid", "pending");
      } catch (e) {
        expect(e).toBeInstanceOf(ContractError);
        expect((e as ContractError).message).toContain("paid → pending");
      }
    });
  });

  describe("assertVendorPaymentNotTerminal", () => {
    it("does not throw for non-terminal statuses", () => {
      expect(() => assertVendorPaymentNotTerminal("pending")).not.toThrow();
      expect(() => assertVendorPaymentNotTerminal("overdue")).not.toThrow();
    });

    it("throws for terminal statuses", () => {
      expect(() => assertVendorPaymentNotTerminal("paid")).toThrow(ContractError);
      expect(() => assertVendorPaymentNotTerminal("cancelled")).toThrow(ContractError);
    });

    it("does not throw for null", () => {
      expect(() => assertVendorPaymentNotTerminal(null)).not.toThrow();
    });
  });

  describe("assertValidVendorPaymentStatus", () => {
    it("accepts all valid statuses", () => {
      for (const status of VENDOR_PAYMENT_STATUSES) {
        expect(() => assertValidVendorPaymentStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid statuses", () => {
      expect(() => assertValidVendorPaymentStatus("invalid")).toThrow(ContractError);
      expect(() => assertValidVendorPaymentStatus("PAID")).toThrow(ContractError);
    });
  });

  describe("assertValidServiceType", () => {
    it("accepts all valid service types", () => {
      for (const type of VENDOR_SERVICE_TYPES) {
        expect(() => assertValidServiceType(type)).not.toThrow();
      }
    });

    it("rejects invalid service types", () => {
      expect(() => assertValidServiceType("invalid")).toThrow(ContractError);
    });
  });

  describe("assertValidBudgetCategory", () => {
    it("accepts all valid categories", () => {
      for (const category of BUDGET_CATEGORIES) {
        expect(() => assertValidBudgetCategory(category)).not.toThrow();
      }
    });

    it("rejects invalid categories", () => {
      expect(() => assertValidBudgetCategory("invalid")).toThrow(ContractError);
    });
  });

  describe("canMarkVendorPaymentPaid", () => {
    it("allows from pending", () => {
      expect(canMarkVendorPaymentPaid("pending").allowed).toBe(true);
    });

    it("allows from overdue (late payment)", () => {
      expect(canMarkVendorPaymentPaid("overdue").allowed).toBe(true);
    });

    it("blocks from paid (already paid)", () => {
      const result = canMarkVendorPaymentPaid("paid");
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("already paid");
    });

    it("blocks from cancelled", () => {
      const result = canMarkVendorPaymentPaid("cancelled");
      expect(result.allowed).toBe(false);
    });

    it("blocks when status is not in transition map (line 146 invalid-transition branch)", () => {
      // Non-terminal unknown status has no valid transition to "paid" → hits the second guard
      const unknownStatus = "nonexistent" as unknown as Parameters<typeof canMarkVendorPaymentPaid>[0];
      const result = canMarkVendorPaymentPaid(unknownStatus);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("Cannot mark as paid from status");
    });
  });

  describe("canCancelVendorPayment", () => {
    it("allows from pending", () => {
      expect(canCancelVendorPayment("pending").allowed).toBe(true);
    });

    it("allows from overdue", () => {
      expect(canCancelVendorPayment("overdue").allowed).toBe(true);
    });

    it("blocks from paid", () => {
      const result = canCancelVendorPayment("paid");
      expect(result.allowed).toBe(false);
    });

    it("blocks from cancelled (already cancelled)", () => {
      const result = canCancelVendorPayment("cancelled");
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("already cancelled");
    });

    it("blocks when status is not in transition map (line 167 invalid-transition branch)", () => {
      // Non-terminal unknown status has no valid transition to "cancelled" → hits the second guard
      const unknownStatus = "nonexistent" as unknown as Parameters<typeof canCancelVendorPayment>[0];
      const result = canCancelVendorPayment(unknownStatus);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("Cannot cancel from status");
    });
  });

  describe("assertValidVendorPaymentAmount", () => {
    it("accepts valid amounts", () => {
      expect(() => assertValidVendorPaymentAmount(100)).not.toThrow();
      expect(() => assertValidVendorPaymentAmount(0.01)).not.toThrow();
      expect(() => assertValidVendorPaymentAmount(999999)).not.toThrow();
    });

    it("rejects zero or negative", () => {
      expect(() => assertValidVendorPaymentAmount(0)).toThrow(ContractError);
      expect(() => assertValidVendorPaymentAmount(-100)).toThrow(ContractError);
    });

    it("rejects excessively large amounts", () => {
      expect(() => assertValidVendorPaymentAmount(1000001)).toThrow(ContractError);
    });
  });

  describe("assertPaidPaymentHasDate", () => {
    it("does not throw for paid with date", () => {
      expect(() => assertPaidPaymentHasDate("paid", "2025-01-01")).not.toThrow();
    });

    it("throws for paid without date", () => {
      expect(() => assertPaidPaymentHasDate("paid", null)).toThrow(ContractError);
    });

    it("does not throw for non-paid statuses", () => {
      expect(() => assertPaidPaymentHasDate("pending", null)).not.toThrow();
      expect(() => assertPaidPaymentHasDate("overdue", null)).not.toThrow();
    });
  });

  describe("getNextVendorPaymentStatuses", () => {
    it("returns correct next statuses from pending", () => {
      const next = getNextVendorPaymentStatuses("pending");
      expect(next).toContain("paid");
      expect(next).toContain("overdue");
      expect(next).toContain("cancelled");
    });

    it("returns correct next statuses from overdue", () => {
      const next = getNextVendorPaymentStatuses("overdue");
      expect(next).toContain("paid");
      expect(next).toContain("cancelled");
      expect(next).not.toContain("pending");
    });

    it("returns empty array for terminal statuses", () => {
      expect(getNextVendorPaymentStatuses("paid")).toEqual([]);
      expect(getNextVendorPaymentStatuses("cancelled")).toEqual([]);
    });
  });

  describe("assertDueDateValid", () => {
    // Use fake timers to control 'today'
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("does not throw if dueDate is null", () => {
      expect(() => assertDueDateValid(null, "pending")).not.toThrow();
    });

    it("does not throw if status is not pending", () => {
      vi.setSystemTime(new Date("2025-01-01T12:00:00Z"));
      expect(() => assertDueDateValid("2024-12-01", "paid")).not.toThrow();
      expect(() => assertDueDateValid("2024-12-01", "overdue")).not.toThrow();
      expect(() => assertDueDateValid("2024-12-01", "cancelled")).not.toThrow();
    });

    it("does not throw if dueDate is in the future for pending status", () => {
      vi.setSystemTime(new Date("2025-01-01T12:00:00Z"));
      expect(() => assertDueDateValid("2025-02-01", "pending")).not.toThrow();
    });

    it("does not throw if dueDate is in the past for pending status (only warns)", () => {
      vi.setSystemTime(new Date("2025-01-01T12:00:00Z"));
      // The contract code explicitly states: "Only warn, don't throw - past due dates are valid for overdue payments"
      // So this should not throw a ContractError, but the branch will be covered.
      expect(() => assertDueDateValid("2024-12-01", "pending")).not.toThrow();
    });
  });

  describe("shouldBeOverdue", () => {
    it("returns true for pending with past due date", () => {
      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 1);
      expect(shouldBeOverdue("pending", pastDate.toISOString())).toBe(true);
    });

    it("returns false for pending with future due date", () => {
      const futureDate = new Date();
      futureDate.setDate(futureDate.getDate() + 7);
      expect(shouldBeOverdue("pending", futureDate.toISOString())).toBe(false);
    });

    it("returns false for non-pending statuses", () => {
      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 1);
      expect(shouldBeOverdue("paid", pastDate.toISOString())).toBe(false);
      expect(shouldBeOverdue("overdue", pastDate.toISOString())).toBe(false);
    });

    it("returns false for null due date", () => {
      expect(shouldBeOverdue("pending", null)).toBe(false);
    });
  });

  describe("budget helpers", () => {
    describe("calculateBudgetVariance", () => {
      it("calculates positive variance (under budget)", () => {
        expect(calculateBudgetVariance(1000, 800)).toBe(200);
      });

      it("calculates negative variance (over budget)", () => {
        expect(calculateBudgetVariance(1000, 1200)).toBe(-200);
      });

      it("handles null actual (no spending)", () => {
        expect(calculateBudgetVariance(1000, null)).toBe(1000);
      });
    });

    describe("isOverBudget", () => {
      it("returns true when actual exceeds estimated", () => {
        expect(isOverBudget(1000, 1200)).toBe(true);
      });

      it("returns false when actual is under estimated", () => {
        expect(isOverBudget(1000, 800)).toBe(false);
      });

      it("returns false when actual equals estimated", () => {
        expect(isOverBudget(1000, 1000)).toBe(false);
      });

      it("returns false for null actual", () => {
        expect(isOverBudget(1000, null)).toBe(false);
      });
    });
  });

  describe("constants", () => {
    it("VENDOR_TERMINAL_STATUSES contains paid and cancelled", () => {
      expect(VENDOR_TERMINAL_STATUSES).toContain("paid");
      expect(VENDOR_TERMINAL_STATUSES).toContain("cancelled");
      expect(VENDOR_TERMINAL_STATUSES).not.toContain("pending");
    });

    it("VENDOR_SERVICE_TYPES contains expected types", () => {
      expect(VENDOR_SERVICE_TYPES).toContain("power");
      expect(VENDOR_SERVICE_TYPES).toContain("water");
      expect(VENDOR_SERVICE_TYPES).toContain("sanitation");
    });

    it("BUDGET_CATEGORIES contains expected categories", () => {
      expect(BUDGET_CATEGORIES).toContain("infrastructure");
      expect(BUDGET_CATEGORIES).toContain("kitchen");
      expect(BUDGET_CATEGORIES).toContain("contingency");
    });
  });
});
