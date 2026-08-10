import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertCanSealContainer,
  assertItemVerified,
  assertValidContainerProcessingPhase,
  assertValidContainerProcessingTransition,
  CONTAINER_PROCESSING_PHASES,
  type ContainerSession,
  calculateQuantityDifference,
  calculateVerificationProgress,
  canSealContainer,
  hasQuantityDiscrepancy,
  isContainerSessionComplete,
  isItemVerified,
  isValidContainerProcessingTransition,
} from "./summer-camp";

describe("Container Processing Workflow", () => {
  describe("isValidContainerProcessingTransition", () => {
    it("follows linear flow", () => {
      expect(isValidContainerProcessingTransition("sealed", "unpacking")).toBe(true);
      expect(isValidContainerProcessingTransition("unpacking", "processing")).toBe(true);
      expect(isValidContainerProcessingTransition("processing", "repacking")).toBe(true);
      expect(isValidContainerProcessingTransition("repacking", "sealed_verified")).toBe(true);
    });

    it("allows reopening verified containers", () => {
      expect(isValidContainerProcessingTransition("sealed_verified", "unpacking")).toBe(true);
    });

    it("blocks skipping phases", () => {
      expect(isValidContainerProcessingTransition("sealed", "processing")).toBe(false);
      expect(isValidContainerProcessingTransition("unpacking", "sealed_verified")).toBe(false);
    });

    it("blocks going backwards", () => {
      expect(isValidContainerProcessingTransition("processing", "unpacking")).toBe(false);
      expect(isValidContainerProcessingTransition("repacking", "processing")).toBe(false);
    });
  });

  describe("assertValidContainerProcessingTransition", () => {
    it("allows null -> any phase", () => {
      for (const phase of CONTAINER_PROCESSING_PHASES) {
        expect(() => assertValidContainerProcessingTransition(null, phase)).not.toThrow();
      }
    });

    it("throws for invalid transitions", () => {
      expect(() => assertValidContainerProcessingTransition("sealed", "repacking")).toThrow(ContractError);
    });
  });

  describe("assertValidContainerProcessingPhase", () => {
    it("accepts valid phases", () => {
      for (const phase of CONTAINER_PROCESSING_PHASES) {
        expect(() => assertValidContainerProcessingPhase(phase)).not.toThrow();
      }
    });

    it("rejects invalid phase", () => {
      expect(() => assertValidContainerProcessingPhase("open")).toThrow(ContractError);
    });
  });
});

describe("Inventory Verification", () => {
  const verifiedItem = {
    item_id: "item-1",
    expected_quantity: 10,
    actual_quantity: 10,
    condition: "functional" as const,
    verified_by: "user-1",
    verified_at: "2025-01-01",
    notes: null,
  };

  const unverifiedItem = {
    item_id: "item-2",
    expected_quantity: 5,
    actual_quantity: null,
    condition: null,
    verified_by: null,
    verified_at: null,
    notes: null,
  };

  const discrepantItem = {
    item_id: "item-3",
    expected_quantity: 10,
    actual_quantity: 8,
    condition: "functional" as const,
    verified_by: "user-1",
    verified_at: "2025-01-01",
    notes: "2 items missing",
  };

  describe("isItemVerified", () => {
    it("returns true for verified items", () => {
      expect(isItemVerified(verifiedItem)).toBe(true);
    });

    it("returns false for unverified items", () => {
      expect(isItemVerified(unverifiedItem)).toBe(false);
    });
  });

  describe("hasQuantityDiscrepancy", () => {
    it("returns false for matching quantities", () => {
      expect(hasQuantityDiscrepancy(verifiedItem)).toBe(false);
    });

    it("returns true for mismatched quantities", () => {
      expect(hasQuantityDiscrepancy(discrepantItem)).toBe(true);
    });

    it("returns false for unverified items", () => {
      expect(hasQuantityDiscrepancy(unverifiedItem)).toBe(false);
    });
  });

  describe("calculateQuantityDifference", () => {
    it("returns 0 for matching quantities", () => {
      expect(calculateQuantityDifference(verifiedItem)).toBe(0);
    });

    it("returns negative for missing items", () => {
      expect(calculateQuantityDifference(discrepantItem)).toBe(-2);
    });

    it("returns null for unverified items", () => {
      expect(calculateQuantityDifference(unverifiedItem)).toBeNull();
    });
  });

  describe("assertItemVerified", () => {
    it("passes for verified items", () => {
      expect(() => assertItemVerified(verifiedItem)).not.toThrow();
    });

    it("throws for unverified items", () => {
      expect(() => assertItemVerified(unverifiedItem)).toThrow(ContractError);
    });
  });
});

describe("Container Session", () => {
  const completeSession = {
    container_location: "container_b1" as const,
    processing_phase: "sealed_verified" as const,
    items_total: 50,
    items_verified: 50,
    items_with_discrepancy: 2,
    started_at: "2025-01-01T09:00:00Z",
    completed_at: "2025-01-01T17:00:00Z",
  };

  const incompleteSession = {
    container_location: "container_b2" as const,
    processing_phase: "processing" as const,
    items_total: 50,
    items_verified: 30,
    items_with_discrepancy: 1,
    started_at: "2025-01-01T09:00:00Z",
    completed_at: null,
  };

  const readyToSealSession = {
    container_location: "container_b1" as const,
    processing_phase: "repacking" as const,
    items_total: 50,
    items_verified: 50,
    items_with_discrepancy: 0,
    started_at: "2025-01-01T09:00:00Z",
    completed_at: null,
  };

  describe("isContainerSessionComplete", () => {
    it("returns true for complete sessions", () => {
      expect(isContainerSessionComplete(completeSession)).toBe(true);
    });

    it("returns false for incomplete sessions", () => {
      expect(isContainerSessionComplete(incompleteSession)).toBe(false);
    });

    it("returns false if not sealed_verified", () => {
      expect(isContainerSessionComplete(readyToSealSession)).toBe(false);
    });
  });

  describe("calculateVerificationProgress", () => {
    it("returns 100 for empty containers", () => {
      const empty = { ...completeSession, items_total: 0, items_verified: 0 };
      expect(calculateVerificationProgress(empty)).toBe(100);
    });

    it("calculates percentage correctly", () => {
      expect(calculateVerificationProgress(incompleteSession)).toBe(60);
      expect(calculateVerificationProgress(completeSession)).toBe(100);
    });
  });

  describe("canSealContainer", () => {
    it("allows sealing ready containers", () => {
      expect(canSealContainer(readyToSealSession).allowed).toBe(true);
    });

    it("blocks sealing with unverified items", () => {
      const result = canSealContainer(incompleteSession);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("20 items");
    });

    it("blocks sealing from wrong phase", () => {
      const wrongPhase = { ...readyToSealSession, processing_phase: "processing" as const };
      const result = canSealContainer(wrongPhase);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("repacking");
    });
  });

  describe("assertCanSealContainer", () => {
    it("passes for ready containers", () => {
      expect(() => assertCanSealContainer(readyToSealSession)).not.toThrow();
    });

    it("throws for not-ready containers", () => {
      expect(() => assertCanSealContainer(incompleteSession)).toThrow(ContractError);
    });
  });
});

describe("Container Processing Transition — same-state early return", () => {
  it("allows same-state container processing transition (from === to)", () => {
    expect(() => assertValidContainerProcessingTransition("sealed", "sealed")).not.toThrow();
    expect(() => assertValidContainerProcessingTransition("sealed_verified", "sealed_verified")).not.toThrow();
  });
});

describe("canSealContainer — items verified but wrong phase", () => {
  it("rejects sealing when all items verified but phase is not repacking", () => {
    const session: ContainerSession = {
      container_location: "container_b1",
      processing_phase: "processing",
      items_total: 5,
      items_verified: 5,
      items_with_discrepancy: 0,
      started_at: "2025-06-01",
      completed_at: null,
    };
    const result = canSealContainer(session);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("repacking");
  });
});

describe("isContainerSessionComplete — additional branches", () => {
  it("returns false when all items verified but phase is not sealed_verified", () => {
    const session: ContainerSession = {
      container_location: "container_b1",
      processing_phase: "repacking",
      items_total: 5,
      items_verified: 5,
      items_with_discrepancy: 0,
      started_at: "2025-06-01",
      completed_at: null,
    };
    expect(isContainerSessionComplete(session)).toBe(false);
  });

  it("returns false when phase is sealed_verified but items not all verified", () => {
    const session: ContainerSession = {
      container_location: "container_b1",
      processing_phase: "sealed_verified",
      items_total: 5,
      items_verified: 3,
      items_with_discrepancy: 0,
      started_at: "2025-06-01",
      completed_at: null,
    };
    expect(isContainerSessionComplete(session)).toBe(false);
  });
});

describe("isItemVerified — additional branches", () => {
  it("returns false when actual_quantity is set but verified_by is null", () => {
    const item = {
      item_id: "item-1",
      expected_quantity: 10,
      actual_quantity: 10,
      condition: null,
      verified_by: null,
      verified_at: null,
      notes: null,
    };
    expect(isItemVerified(item)).toBe(false);
  });

  it("returns false when verified_by is set but actual_quantity is null", () => {
    const item = {
      item_id: "item-1",
      expected_quantity: 10,
      actual_quantity: null,
      condition: null,
      verified_by: "user-1",
      verified_at: null,
      notes: null,
    };
    expect(isItemVerified(item)).toBe(false);
  });
});

describe("isValidContainerProcessingTransition — same-state returns true", () => {
  it("returns true for same-state container processing transitions", () => {
    // Exercises the `if (from === to) return true` branch
    for (const phase of CONTAINER_PROCESSING_PHASES) {
      expect(isValidContainerProcessingTransition(phase, phase)).toBe(true);
    }
  });
});

describe("assertValidContainerProcessingTransition — valid non-same-state transition", () => {
  it("does not throw for a valid non-same-state container processing transition", () => {
    // Exercises the false branch of `if (!isValidContainerProcessingTransition(from, to))`
    expect(() => assertValidContainerProcessingTransition("sealed", "unpacking")).not.toThrow();
    expect(() => assertValidContainerProcessingTransition("unpacking", "processing")).not.toThrow();
    expect(() => assertValidContainerProcessingTransition("processing", "repacking")).not.toThrow();
    expect(() => assertValidContainerProcessingTransition("repacking", "sealed_verified")).not.toThrow();
  });
});
