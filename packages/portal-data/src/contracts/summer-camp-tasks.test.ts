import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertCanSignUpForTask,
  assertValidRequiredSkill,
  assertValidRequiredSkills,
  assertValidSummerCampTaskCategory,
  assertValidTaskSignupStatus,
  assertValidTaskSignupTransition,
  canSignUpForTask,
  getMissingSkills,
  hasRequiredSkills,
  isInventoryTask,
  isValidTaskSignupTransition,
  REQUIRED_SKILLS,
  SUMMER_CAMP_TASK_CATEGORIES,
  TASK_SIGNUP_STATUSES,
} from "./summer-camp";

describe("Task Signup State Machine", () => {
  describe("isValidTaskSignupTransition", () => {
    it("allows same-state transitions", () => {
      for (const status of TASK_SIGNUP_STATUSES) {
        expect(isValidTaskSignupTransition(status, status)).toBe(true);
      }
    });

    it("allows signed_up -> completed", () => {
      expect(isValidTaskSignupTransition("signed_up", "completed")).toBe(true);
    });

    it("allows signed_up -> no_show", () => {
      expect(isValidTaskSignupTransition("signed_up", "no_show")).toBe(true);
    });

    it("allows no_show -> signed_up (re-signup)", () => {
      expect(isValidTaskSignupTransition("no_show", "signed_up")).toBe(true);
    });

    it("blocks completed -> any transition", () => {
      expect(isValidTaskSignupTransition("completed", "signed_up")).toBe(false);
      expect(isValidTaskSignupTransition("completed", "no_show")).toBe(false);
    });
  });

  describe("assertValidTaskSignupTransition", () => {
    it("allows null -> any status", () => {
      for (const status of TASK_SIGNUP_STATUSES) {
        expect(() => assertValidTaskSignupTransition(null, status)).not.toThrow();
      }
    });

    it("throws for invalid transitions", () => {
      expect(() => assertValidTaskSignupTransition("completed", "signed_up")).toThrow(ContractError);
    });
  });

  describe("assertValidTaskSignupStatus", () => {
    it("accepts valid statuses", () => {
      for (const status of TASK_SIGNUP_STATUSES) {
        expect(() => assertValidTaskSignupStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid status", () => {
      expect(() => assertValidTaskSignupStatus("in_progress")).toThrow(ContractError);
    });
  });
});

describe("Summer Camp Task Categories", () => {
  describe("assertValidSummerCampTaskCategory", () => {
    it("accepts valid categories", () => {
      for (const cat of SUMMER_CAMP_TASK_CATEGORIES) {
        expect(() => assertValidSummerCampTaskCategory(cat)).not.toThrow();
      }
    });

    it("rejects invalid category", () => {
      expect(() => assertValidSummerCampTaskCategory("construction")).toThrow(ContractError);
    });
  });

  describe("isInventoryTask", () => {
    it("returns true for inventory-related categories", () => {
      expect(isInventoryTask("inventory_count")).toBe(true);
      expect(isInventoryTask("inventory_sort")).toBe(true);
      expect(isInventoryTask("inventory_repair")).toBe(true);
      expect(isInventoryTask("container_unpack")).toBe(true);
      expect(isInventoryTask("container_repack")).toBe(true);
    });

    it("returns false for non-inventory categories", () => {
      expect(isInventoryTask("welding")).toBe(false);
      expect(isInventoryTask("building")).toBe(false);
      expect(isInventoryTask("cleaning")).toBe(false);
    });
  });
});

describe("Required Skills", () => {
  describe("assertValidRequiredSkill", () => {
    it("accepts valid skills", () => {
      for (const skill of REQUIRED_SKILLS) {
        expect(() => assertValidRequiredSkill(skill)).not.toThrow();
      }
    });

    it("rejects invalid skill", () => {
      expect(() => assertValidRequiredSkill("cooking")).toThrow(ContractError);
    });
  });

  describe("assertValidRequiredSkills", () => {
    it("accepts valid skill arrays", () => {
      expect(() => assertValidRequiredSkills(["welding", "power_tools"])).not.toThrow();
      expect(() => assertValidRequiredSkills([])).not.toThrow();
    });

    it("rejects arrays with invalid skills", () => {
      expect(() => assertValidRequiredSkills(["welding", "invalid_skill"])).toThrow(ContractError);
    });
  });
});

describe("Task Signup Validation", () => {
  describe("canSignUpForTask", () => {
    it("allows signup when not already signed up and has capacity", () => {
      expect(canSignUpForTask(5, 10, false).allowed).toBe(true);
    });

    it("blocks if already signed up", () => {
      const result = canSignUpForTask(5, 10, true);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("Already signed up");
    });

    it("blocks if task is full", () => {
      const result = canSignUpForTask(10, 10, false);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("full");
    });

    it("allows signup with no max limit", () => {
      expect(canSignUpForTask(100, null, false).allowed).toBe(true);
    });
  });

  describe("assertCanSignUpForTask", () => {
    it("passes for valid signup", () => {
      expect(() => assertCanSignUpForTask(5, 10, false)).not.toThrow();
    });

    it("throws for invalid signup", () => {
      expect(() => assertCanSignUpForTask(5, 10, true)).toThrow(ContractError);
    });
  });

  describe("hasRequiredSkills", () => {
    it("returns true for no required skills", () => {
      expect(hasRequiredSkills([], [])).toBe(true);
      expect(hasRequiredSkills(["welding"], [])).toBe(true);
    });

    it("returns true when user has all required skills", () => {
      expect(hasRequiredSkills(["welding", "power_tools"], ["welding"])).toBe(true);
    });

    it("returns false when missing skills", () => {
      expect(hasRequiredSkills(["welding"], ["welding", "electrical"])).toBe(false);
    });
  });

  describe("getMissingSkills", () => {
    it("returns empty for no required skills", () => {
      expect(getMissingSkills(["welding"], [])).toEqual([]);
    });

    it("returns empty when user has all skills", () => {
      expect(getMissingSkills(["welding", "electrical"], ["welding"])).toEqual([]);
    });

    it("returns missing skills", () => {
      expect(getMissingSkills(["welding"], ["welding", "electrical", "plumbing"])).toEqual(["electrical", "plumbing"]);
    });
  });
});

describe("Task Signup Transition — same-state early return", () => {
  it("allows same-state task signup transition (from === to)", () => {
    expect(() => assertValidTaskSignupTransition("signed_up", "signed_up")).not.toThrow();
    expect(() => assertValidTaskSignupTransition("completed", "completed")).not.toThrow();
  });
});

describe("assertValidTaskSignupTransition — valid non-same-state transition", () => {
  it("does not throw for a valid task signup transition that is not same-state", () => {
    // Exercises the false branch of `if (!isValidTaskSignupTransition(from, to))`
    expect(() => assertValidTaskSignupTransition("signed_up", "completed")).not.toThrow();
    expect(() => assertValidTaskSignupTransition("signed_up", "no_show")).not.toThrow();
    expect(() => assertValidTaskSignupTransition("no_show", "signed_up")).not.toThrow();
  });
});
