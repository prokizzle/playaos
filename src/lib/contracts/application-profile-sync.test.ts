import { describe, expect, it } from "vitest";

import { assertApplicationProfileSync, isValidStatusPair, VALID_STATUS_PAIRS } from "./application-profile-sync";
import { ContractError } from "./index";

describe("Application ↔ Profile Status Sync Invariant", () => {
  describe("VALID_STATUS_PAIRS", () => {
    it("contains all expected pairs", () => {
      expect(VALID_STATUS_PAIRS).toHaveLength(9);
      expect(VALID_STATUS_PAIRS).toContainEqual(["draft", "registered"]);
      expect(VALID_STATUS_PAIRS).toContainEqual(["pending", "pending"]);
      expect(VALID_STATUS_PAIRS).toContainEqual(["invite_sent", "invite_sent"]);
      expect(VALID_STATUS_PAIRS).toContainEqual(["interview_scheduled", "interview_scheduled"]);
      expect(VALID_STATUS_PAIRS).toContainEqual(["interviewed", "interviewed"]);
      expect(VALID_STATUS_PAIRS).toContainEqual(["approved", "approved"]);
      expect(VALID_STATUS_PAIRS).toContainEqual(["approved", "active"]);
      expect(VALID_STATUS_PAIRS).toContainEqual(["waitlisted", "waitlisted"]);
      expect(VALID_STATUS_PAIRS).toContainEqual(["rejected", "rejected"]);
    });
  });

  describe("isValidStatusPair", () => {
    it("returns true for all valid pairs", () => {
      for (const [appStatus, profileStatus] of VALID_STATUS_PAIRS) {
        expect(isValidStatusPair(appStatus, profileStatus)).toBe(true);
      }
    });

    it("returns true for approved/active (post-payment)", () => {
      expect(isValidStatusPair("approved", "active")).toBe(true);
    });

    it("returns false for desynced pairs", () => {
      // Application ahead of profile
      expect(isValidStatusPair("interview_scheduled", "invite_sent")).toBe(false);
      // Profile ahead of application
      expect(isValidStatusPair("pending", "approved")).toBe(false);
      // Mismatched decision statuses
      expect(isValidStatusPair("approved", "rejected")).toBe(false);
      expect(isValidStatusPair("rejected", "approved")).toBe(false);
    });

    it("returns false for unknown status strings", () => {
      expect(isValidStatusPair("unknown", "pending")).toBe(false);
      expect(isValidStatusPair("pending", "unknown")).toBe(false);
      expect(isValidStatusPair("foo", "bar")).toBe(false);
    });

    it("returns false for empty strings", () => {
      expect(isValidStatusPair("", "")).toBe(false);
      expect(isValidStatusPair("approved", "")).toBe(false);
      expect(isValidStatusPair("", "approved")).toBe(false);
    });
  });

  describe("assertApplicationProfileSync", () => {
    it("does not throw for valid pairs", () => {
      for (const [appStatus, profileStatus] of VALID_STATUS_PAIRS) {
        expect(() => assertApplicationProfileSync(appStatus, profileStatus)).not.toThrow();
      }
    });

    it("throws ContractError with type 'invariant' for invalid pairs", () => {
      try {
        assertApplicationProfileSync("interview_scheduled", "invite_sent");
        expect.fail("Should have thrown");
      } catch (e) {
        expect(e).toBeInstanceOf(ContractError);
        expect((e as ContractError).type).toBe("invariant");
      }
    });

    it("includes both statuses in error message", () => {
      try {
        assertApplicationProfileSync("approved", "pending");
        expect.fail("Should have thrown");
      } catch (e) {
        expect(e).toBeInstanceOf(ContractError);
        expect((e as ContractError).message).toContain("approved");
        expect((e as ContractError).message).toContain("pending");
        expect((e as ContractError).message).toContain("desync");
      }
    });

    it("throws for unknown status strings", () => {
      expect(() => assertApplicationProfileSync("invalid", "status")).toThrow(ContractError);
    });

    it("throws for empty strings", () => {
      expect(() => assertApplicationProfileSync("", "")).toThrow(ContractError);
    });
  });

  describe("coverage audit", () => {
    /**
     * All code paths that call assertApplicationProfileSync().
     * Update this list when adding new call sites so future audits are easy.
     */
    const EXPECTED_CALL_SITES = [
      "src/app/(portal)/admin/applications/actions.ts",
      "src/app/(portal)/admin/payments/actions.ts",
      "src/app/api/admin/applications/[id]/route.ts",
      "src/app/api/booking/[slug]/route.ts",
      "src/app/api/member/application/route.ts",
      "src/app/(public)/apply/actions.ts",
      "src/lib/webhooks/givebutter.ts",
    ];

    it("documents all known call sites", () => {
      // This test serves as documentation. If a new call site is added,
      // add it to EXPECTED_CALL_SITES above so the audit trail stays current.
      expect(EXPECTED_CALL_SITES.length).toBeGreaterThanOrEqual(7);
    });

    it("covers both application submission and payment activation paths", () => {
      // Submission path: (pending, pending)
      expect(() => assertApplicationProfileSync("pending", "pending")).not.toThrow();
      // Payment activation path: (approved, active)
      expect(() => assertApplicationProfileSync("approved", "active")).not.toThrow();
    });
  });
});
