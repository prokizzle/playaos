import { describe, expect, it } from "vitest";

import {
  assertCanActivateMember,
  assertRvOwnerHasDuesRequirement,
  assertValidDuesType,
  assertValidPaymentAmount,
  assertValidPaymentStatus,
  assertValidPaymentTransition,
  assertValidRvAmperage,
  canActivateMember,
  DUES_TYPES,
  getNextPaymentStatuses,
  getRequiredDuesTypes,
  getRvDuesType,
  hasMetDuesRequirements,
  isTerminalPaymentStatus,
  isValidPaymentTransition,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PAYMENT_TRANSITIONS,
  RV_DUES_TYPES,
  VALID_RV_AMPERAGES,
} from "./dues";
import { ContractError } from "./index";

describe("Dues Contracts", () => {
  describe("assertValidDuesType", () => {
    it("accepts all valid dues types", () => {
      for (const duesType of DUES_TYPES) {
        expect(() => assertValidDuesType(duesType)).not.toThrow();
      }
    });

    it("rejects invalid dues types", () => {
      expect(() => assertValidDuesType("invalid")).toThrow(ContractError);
      expect(() => assertValidDuesType("BASE_DUES")).toThrow(ContractError);
      expect(() => assertValidDuesType("")).toThrow(ContractError);
    });
  });

  describe("assertValidPaymentAmount", () => {
    it("accepts valid amounts", () => {
      expect(() => assertValidPaymentAmount(1)).not.toThrow();
      expect(() => assertValidPaymentAmount(100)).not.toThrow();
      expect(() => assertValidPaymentAmount(500.5)).not.toThrow();
      expect(() => assertValidPaymentAmount(0.01)).not.toThrow();
    });

    it("rejects zero or negative amounts", () => {
      expect(() => assertValidPaymentAmount(0)).toThrow(ContractError);
      expect(() => assertValidPaymentAmount(-1)).toThrow(ContractError);
      expect(() => assertValidPaymentAmount(-100)).toThrow(ContractError);
    });

    it("rejects excessively large amounts", () => {
      expect(() => assertValidPaymentAmount(100001)).toThrow(ContractError);
      expect(() => assertValidPaymentAmount(1000000)).toThrow(ContractError);
    });

    it("rejects NaN", () => {
      expect(() => assertValidPaymentAmount(Number.NaN)).toThrow(ContractError);
    });
  });

  describe("assertValidRvAmperage", () => {
    it("accepts valid amperages", () => {
      expect(() => assertValidRvAmperage(30)).not.toThrow();
      expect(() => assertValidRvAmperage(50)).not.toThrow();
    });

    it("rejects invalid amperages", () => {
      expect(() => assertValidRvAmperage(20)).toThrow(ContractError);
      expect(() => assertValidRvAmperage(40)).toThrow(ContractError);
      expect(() => assertValidRvAmperage(100)).toThrow(ContractError);
    });
  });

  describe("getRvDuesType", () => {
    it("returns rv_30amp for 30 amp", () => {
      expect(getRvDuesType(30)).toBe("rv_30amp");
    });

    it("returns rv_50amp for 50 amp", () => {
      expect(getRvDuesType(50)).toBe("rv_50amp");
    });
  });

  describe("canActivateMember", () => {
    it("allows activation when approved and paid base dues (no RV)", () => {
      const result = canActivateMember("approved", true, false, false);
      expect(result.allowed).toBe(true);
    });

    it("allows activation when approved, paid base dues, and paid RV dues", () => {
      const result = canActivateMember("approved", true, true, true);
      expect(result.allowed).toBe(true);
    });

    it("blocks activation if not approved", () => {
      const result = canActivateMember("pending", true, false, false);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("approved");
    });

    it("blocks activation if not paid base dues", () => {
      const result = canActivateMember("approved", false, false, false);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("base dues");
    });

    it("blocks activation if owns RV but not paid RV dues", () => {
      const result = canActivateMember("approved", true, true, false);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("RV dues");
    });

    it("allows activation if owns RV and paid both dues", () => {
      const result = canActivateMember("approved", true, true, true);
      expect(result.allowed).toBe(true);
    });
  });

  describe("assertCanActivateMember", () => {
    it("does not throw when can activate", () => {
      expect(() => assertCanActivateMember("approved", true, false, false)).not.toThrow();
      expect(() => assertCanActivateMember("approved", true, true, true)).not.toThrow();
    });

    it("throws when cannot activate", () => {
      expect(() => assertCanActivateMember("pending", true, false, false)).toThrow(ContractError);
      expect(() => assertCanActivateMember("approved", false, false, false)).toThrow(ContractError);
      expect(() => assertCanActivateMember("approved", true, true, false)).toThrow(ContractError);
    });
  });

  describe("assertRvOwnerHasDuesRequirement", () => {
    it("does not throw for non-RV owner", () => {
      expect(() => assertRvOwnerHasDuesRequirement(false, null)).not.toThrow();
    });

    it("does not throw for RV owner with valid amperage", () => {
      expect(() => assertRvOwnerHasDuesRequirement(true, 30)).not.toThrow();
      expect(() => assertRvOwnerHasDuesRequirement(true, 50)).not.toThrow();
    });

    it("throws for RV owner without amperage", () => {
      expect(() => assertRvOwnerHasDuesRequirement(true, null)).toThrow(ContractError);
    });

    it("throws for RV owner with invalid amperage", () => {
      expect(() => assertRvOwnerHasDuesRequirement(true, 40)).toThrow(ContractError);
    });
  });

  describe("getRequiredDuesTypes", () => {
    it("returns only base_dues for non-RV owner", () => {
      expect(getRequiredDuesTypes(false, null)).toEqual(["base_dues"]);
    });

    it("returns base_dues + rv_30amp for 30amp RV owner", () => {
      expect(getRequiredDuesTypes(true, 30)).toEqual(["base_dues", "rv_30amp"]);
    });

    it("returns base_dues + rv_50amp for 50amp RV owner", () => {
      expect(getRequiredDuesTypes(true, 50)).toEqual(["base_dues", "rv_50amp"]);
    });
  });

  describe("hasMetDuesRequirements", () => {
    it("returns met=true when all dues paid (no RV)", () => {
      const result = hasMetDuesRequirements(false, null, true, false);
      expect(result.met).toBe(true);
      expect(result.missing).toEqual([]);
    });

    it("returns met=true when all dues paid (with RV)", () => {
      const result = hasMetDuesRequirements(true, 30, true, true);
      expect(result.met).toBe(true);
      expect(result.missing).toEqual([]);
    });

    it("returns missing base_dues when not paid", () => {
      const result = hasMetDuesRequirements(false, null, false, false);
      expect(result.met).toBe(false);
      expect(result.missing).toContain("base_dues");
    });

    it("returns missing RV dues when RV owner not paid", () => {
      const result = hasMetDuesRequirements(true, 50, true, false);
      expect(result.met).toBe(false);
      expect(result.missing).toContain("rv_50amp");
    });

    it("returns multiple missing dues", () => {
      const result = hasMetDuesRequirements(true, 30, false, false);
      expect(result.met).toBe(false);
      expect(result.missing).toContain("base_dues");
      expect(result.missing).toContain("rv_30amp");
    });
  });

  describe("Payment Status Transitions", () => {
    describe("PAYMENT_TRANSITIONS", () => {
      it("pending can transition to succeeded or failed", () => {
        expect(PAYMENT_TRANSITIONS.pending).toEqual(["succeeded", "failed"]);
      });

      it("succeeded can only transition to refunded", () => {
        expect(PAYMENT_TRANSITIONS.succeeded).toEqual(["refunded"]);
      });

      it("failed can retry to pending", () => {
        expect(PAYMENT_TRANSITIONS.failed).toEqual(["pending"]);
      });

      it("refunded is terminal", () => {
        expect(PAYMENT_TRANSITIONS.refunded).toEqual([]);
      });
    });

    describe("isValidPaymentTransition", () => {
      it("allows pending → succeeded", () => {
        expect(isValidPaymentTransition("pending", "succeeded")).toBe(true);
      });

      it("allows pending → failed", () => {
        expect(isValidPaymentTransition("pending", "failed")).toBe(true);
      });

      it("allows succeeded → refunded", () => {
        expect(isValidPaymentTransition("succeeded", "refunded")).toBe(true);
      });

      it("allows failed → pending (retry)", () => {
        expect(isValidPaymentTransition("failed", "pending")).toBe(true);
      });

      it("allows same-status transitions", () => {
        for (const status of PAYMENT_STATUSES) {
          expect(isValidPaymentTransition(status, status)).toBe(true);
        }
      });

      it("disallows refunded → any", () => {
        expect(isValidPaymentTransition("refunded", "pending")).toBe(false);
        expect(isValidPaymentTransition("refunded", "succeeded")).toBe(false);
      });

      it("disallows succeeded → pending", () => {
        expect(isValidPaymentTransition("succeeded", "pending")).toBe(false);
      });

      it("disallows pending → refunded (must succeed first)", () => {
        expect(isValidPaymentTransition("pending", "refunded")).toBe(false);
      });
    });

    describe("assertValidPaymentTransition", () => {
      it("allows valid transitions", () => {
        expect(() => assertValidPaymentTransition("pending", "succeeded")).not.toThrow();
        expect(() => assertValidPaymentTransition("succeeded", "refunded")).not.toThrow();
        expect(() => assertValidPaymentTransition("failed", "pending")).not.toThrow();
      });

      it("allows creation in any valid status", () => {
        for (const status of PAYMENT_STATUSES) {
          expect(() => assertValidPaymentTransition(null, status)).not.toThrow();
        }
      });

      it("throws on invalid transitions", () => {
        expect(() => assertValidPaymentTransition("refunded", "pending")).toThrow(ContractError);
        expect(() => assertValidPaymentTransition("pending", "refunded")).toThrow(ContractError);
        expect(() => assertValidPaymentTransition("succeeded", "pending")).toThrow(ContractError);
      });
    });

    describe("assertValidPaymentStatus", () => {
      it("accepts valid statuses", () => {
        for (const status of PAYMENT_STATUSES) {
          expect(() => assertValidPaymentStatus(status)).not.toThrow();
        }
      });

      it("rejects invalid statuses", () => {
        expect(() => assertValidPaymentStatus("cancelled")).toThrow(ContractError);
        expect(() => assertValidPaymentStatus("completed")).toThrow(ContractError);
      });
    });

    describe("getNextPaymentStatuses", () => {
      it("returns succeeded and failed for pending", () => {
        expect(getNextPaymentStatuses("pending")).toEqual(["succeeded", "failed"]);
      });

      it("returns refunded for succeeded", () => {
        expect(getNextPaymentStatuses("succeeded")).toEqual(["refunded"]);
      });

      it("returns empty for refunded (terminal)", () => {
        expect(getNextPaymentStatuses("refunded")).toEqual([]);
      });
    });

    describe("isTerminalPaymentStatus", () => {
      it("refunded is terminal", () => {
        expect(isTerminalPaymentStatus("refunded")).toBe(true);
      });

      it("other statuses are not terminal", () => {
        expect(isTerminalPaymentStatus("pending")).toBe(false);
        expect(isTerminalPaymentStatus("succeeded")).toBe(false);
        expect(isTerminalPaymentStatus("failed")).toBe(false);
      });
    });
  });

  describe("error message snapshots", () => {
    it("assertValidPaymentAmount zero amount message format", () => {
      expect(() => assertValidPaymentAmount(0)).toThrowErrorMatchingInlineSnapshot(
        `[ContractError: Contract violation (precondition): Payment amount must be positive, got: 0]`,
      );
    });

    it("assertValidPaymentAmount negative amount message format", () => {
      expect(() => assertValidPaymentAmount(-5)).toThrowErrorMatchingInlineSnapshot(
        `[ContractError: Contract violation (precondition): Payment amount must be positive, got: -5]`,
      );
    });

    it("assertValidRvAmperage invalid amperage message format", () => {
      expect(() => assertValidRvAmperage(40)).toThrowErrorMatchingInlineSnapshot(
        `[ContractError: Contract violation (precondition): Invalid RV amperage: 40. Must be one of: [30, 50]]`,
      );
    });

    it("assertValidDuesType invalid dues type message format", () => {
      expect(() => assertValidDuesType("membership")).toThrowErrorMatchingInlineSnapshot(
        `[ContractError: Contract violation (precondition): Invalid dues type: membership. Valid types: [base_dues, rv_30amp, rv_50amp, donation]]`,
      );
    });
  });

  describe("constants", () => {
    it("DUES_TYPES contains expected values", () => {
      expect(DUES_TYPES).toContain("base_dues");
      expect(DUES_TYPES).toContain("rv_30amp");
      expect(DUES_TYPES).toContain("rv_50amp");
      expect(DUES_TYPES).toContain("donation");
    });

    it("RV_DUES_TYPES contains only RV types", () => {
      expect(RV_DUES_TYPES).toContain("rv_30amp");
      expect(RV_DUES_TYPES).toContain("rv_50amp");
      expect(RV_DUES_TYPES).not.toContain("base_dues");
    });

    it("VALID_RV_AMPERAGES contains 30 and 50", () => {
      expect(VALID_RV_AMPERAGES).toContain(30);
      expect(VALID_RV_AMPERAGES).toContain(50);
    });

    it("PAYMENT_METHODS contains expected values", () => {
      expect(PAYMENT_METHODS).toContain("givebutter");
      expect(PAYMENT_METHODS).toContain("manual");
      expect(PAYMENT_METHODS).toContain("cash");
    });
  });
});

describe("return value snapshots", () => {
  describe("getNextPaymentStatuses", () => {
    it("pending", () => {
      expect(getNextPaymentStatuses("pending")).toMatchInlineSnapshot(`
        [
          "succeeded",
          "failed",
        ]
      `);
    });

    it("succeeded", () => {
      expect(getNextPaymentStatuses("succeeded")).toMatchInlineSnapshot(`
        [
          "refunded",
        ]
      `);
    });

    it("failed", () => {
      expect(getNextPaymentStatuses("failed")).toMatchInlineSnapshot(`
        [
          "pending",
        ]
      `);
    });

    it("refunded", () => {
      expect(getNextPaymentStatuses("refunded")).toMatchInlineSnapshot(`[]`);
    });
  });

  describe("getRvDuesType", () => {
    it("30 amp", () => {
      expect(getRvDuesType(30)).toMatchInlineSnapshot(`"rv_30amp"`);
    });

    it("50 amp", () => {
      expect(getRvDuesType(50)).toMatchInlineSnapshot(`"rv_50amp"`);
    });
  });

  describe("getRequiredDuesTypes", () => {
    it("non-RV owner", () => {
      expect(getRequiredDuesTypes(false, null)).toMatchInlineSnapshot(`
        [
          "base_dues",
        ]
      `);
    });

    it("30amp RV owner", () => {
      expect(getRequiredDuesTypes(true, 30)).toMatchInlineSnapshot(`
        [
          "base_dues",
          "rv_30amp",
        ]
      `);
    });

    it("50amp RV owner", () => {
      expect(getRequiredDuesTypes(true, 50)).toMatchInlineSnapshot(`
        [
          "base_dues",
          "rv_50amp",
        ]
      `);
    });
  });

  describe("hasMetDuesRequirements", () => {
    it("non-RV, base paid", () => {
      expect(hasMetDuesRequirements(false, null, true, false)).toMatchInlineSnapshot(`
        {
          "met": true,
          "missing": [],
        }
      `);
    });

    it("non-RV, base not paid", () => {
      expect(hasMetDuesRequirements(false, null, false, false)).toMatchInlineSnapshot(`
        {
          "met": false,
          "missing": [
            "base_dues",
          ],
        }
      `);
    });

    it("30amp RV, all paid", () => {
      expect(hasMetDuesRequirements(true, 30, true, true)).toMatchInlineSnapshot(`
        {
          "met": true,
          "missing": [],
        }
      `);
    });

    it("30amp RV, rv not paid", () => {
      expect(hasMetDuesRequirements(true, 30, true, false)).toMatchInlineSnapshot(`
        {
          "met": false,
          "missing": [
            "rv_30amp",
          ],
        }
      `);
    });

    it("50amp RV, nothing paid", () => {
      expect(hasMetDuesRequirements(true, 50, false, false)).toMatchInlineSnapshot(`
        {
          "met": false,
          "missing": [
            "base_dues",
            "rv_50amp",
          ],
        }
      `);
    });
  });

  describe("canActivateMember", () => {
    it("pending + base paid (not approved)", () => {
      expect(canActivateMember("pending", true, false, false)).toMatchInlineSnapshot(`
        {
          "allowed": false,
          "reason": "Member must be in "approved" status to activate, current status: pending",
        }
      `);
    });

    it("approved + base not paid", () => {
      expect(canActivateMember("approved", false, false, false)).toMatchInlineSnapshot(`
        {
          "allowed": false,
          "reason": "Member has not paid base dues",
        }
      `);
    });

    it("approved + base paid, no RV", () => {
      expect(canActivateMember("approved", true, false, false)).toMatchInlineSnapshot(`
        {
          "allowed": true,
        }
      `);
    });

    it("approved + base paid + has RV + rv not paid", () => {
      expect(canActivateMember("approved", true, true, false)).toMatchInlineSnapshot(`
        {
          "allowed": false,
          "reason": "Member owns an RV but has not paid RV dues",
        }
      `);
    });

    it("approved + all paid with RV", () => {
      expect(canActivateMember("approved", true, true, true)).toMatchInlineSnapshot(`
        {
          "allowed": true,
        }
      `);
    });
  });
});
