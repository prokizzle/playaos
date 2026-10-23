import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  areDependenciesMet,
  assertCanComplete,
  assertCanReassign,
  assertDependenciesMet,
  assertDueDateNotPast,
  assertNoCircularDependencies,
  assertPhaseIfRequired,
  assertReasonableWorkload,
  assertSafetyCriticalPreconditions,
  assertTaskNotCancelled,
  assertValidAdminResponsibility,
  assertValidBudgetAmount,
  assertValidEstimatedHours,
  assertValidMinPeople,
  assertValidProcurementTask,
  assertValidTaskCategory,
  assertValidTaskPhase,
  assertValidTaskPriority,
  assertValidTaskStatus,
  assertValidTaskStatusTransition,
  assertValidTaskTeam,
  calculateTaskCompletionPercentage,
  canAssignTask,
  canCompleteTask,
  categoryRequiresPhase,
  getAllowedTaskStatuses,
  getBlockingDependencies,
  getCoordinationLevel,
  getNextTaskStatuses,
  isAdminOverloaded,
  isAdminResponsibility,
  isProcurementTask,
  isTaskOverdue,
  isValidTaskStatusTransition,
  PRIORITY_ORDER,
  TASK_CATEGORIES,
  TASK_PHASES,
  TASK_PRIORITIES,
  TASK_STATUS_TRANSITIONS,
  TASK_STATUSES,
  TASK_TEAMS,
} from "./tasks";

describe("Task Status State Machine", () => {
  describe("isValidTaskStatusTransition", () => {
    it("allows same-state transitions", () => {
      for (const status of TASK_STATUSES) {
        expect(isValidTaskStatusTransition(status, status)).toBe(true);
      }
    });

    it("allows open -> completed", () => {
      expect(isValidTaskStatusTransition("open", "completed")).toBe(true);
    });

    it("allows open -> cancelled", () => {
      expect(isValidTaskStatusTransition("open", "cancelled")).toBe(true);
    });

    it("allows completed -> open (reopen)", () => {
      expect(isValidTaskStatusTransition("completed", "open")).toBe(true);
    });

    it("blocks cancelled -> open", () => {
      expect(isValidTaskStatusTransition("cancelled", "open")).toBe(false);
    });

    it("blocks cancelled -> completed", () => {
      expect(isValidTaskStatusTransition("cancelled", "completed")).toBe(false);
    });

    it("blocks completed -> cancelled", () => {
      expect(isValidTaskStatusTransition("completed", "cancelled")).toBe(false);
    });
  });

  describe("assertValidTaskStatusTransition", () => {
    it("allows null -> any status", () => {
      for (const status of TASK_STATUSES) {
        expect(() => assertValidTaskStatusTransition(null, status)).not.toThrow();
      }
    });

    it("throws for invalid transitions", () => {
      expect(() => assertValidTaskStatusTransition("cancelled", "open")).toThrow(ContractError);
    });
  });

  describe("assertTaskNotCancelled", () => {
    it("allows non-cancelled statuses", () => {
      expect(() => assertTaskNotCancelled("open")).not.toThrow();
      expect(() => assertTaskNotCancelled("completed")).not.toThrow();
      expect(() => assertTaskNotCancelled(null)).not.toThrow();
    });

    it("throws for cancelled", () => {
      expect(() => assertTaskNotCancelled("cancelled")).toThrow(ContractError);
    });
  });

  describe("getNextTaskStatuses", () => {
    it("returns correct transitions", () => {
      expect(getNextTaskStatuses("open")).toEqual(["completed", "cancelled"]);
      expect(getNextTaskStatuses("completed")).toEqual(["open"]);
      expect(getNextTaskStatuses("cancelled")).toEqual([]);
    });
  });

  describe("getAllowedTaskStatuses", () => {
    const fallback = ["open", "completed", "cancelled"] as const;

    it("returns current status plus valid transitions", () => {
      const result = getAllowedTaskStatuses("open", fallback);
      expect(result).toEqual(["open", "completed", "cancelled"]);
    });

    it("includes current status first", () => {
      const result = getAllowedTaskStatuses("open", fallback);
      expect(result[0]).toBe("open");
    });

    it("returns only open for completed (reopen)", () => {
      const result = getAllowedTaskStatuses("completed", fallback);
      expect(result).toEqual(["completed", "open"]);
    });

    it("returns only current for cancelled (terminal)", () => {
      const result = getAllowedTaskStatuses("cancelled", fallback);
      expect(result).toEqual(["cancelled"]);
    });

    it("returns fallback for unrecognized status", () => {
      const result = getAllowedTaskStatuses("unknown_status", fallback);
      expect(result).toBe(fallback);
    });
  });
});

describe("Task Validators", () => {
  describe("assertValidTaskStatus", () => {
    it("accepts valid statuses", () => {
      for (const status of TASK_STATUSES) {
        expect(() => assertValidTaskStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid status", () => {
      expect(() => assertValidTaskStatus("pending")).toThrow(ContractError);
    });
  });

  describe("assertValidTaskPhase", () => {
    it("accepts valid phases", () => {
      for (const phase of TASK_PHASES) {
        expect(() => assertValidTaskPhase(phase)).not.toThrow();
      }
    });

    it("rejects invalid phase", () => {
      expect(() => assertValidTaskPhase("summer")).toThrow(ContractError);
    });
  });

  describe("assertValidTaskCategory", () => {
    it("accepts valid categories", () => {
      for (const cat of TASK_CATEGORIES) {
        expect(() => assertValidTaskCategory(cat)).not.toThrow();
      }
    });

    it("rejects invalid category", () => {
      expect(() => assertValidTaskCategory("random")).toThrow(ContractError);
    });
  });

  describe("assertValidTaskTeam", () => {
    it("accepts valid teams", () => {
      for (const team of TASK_TEAMS) {
        expect(() => assertValidTaskTeam(team)).not.toThrow();
      }
    });

    it("rejects invalid team", () => {
      expect(() => assertValidTaskTeam("marketing")).toThrow(ContractError);
    });
  });

  describe("assertValidTaskPriority", () => {
    it("accepts valid priorities", () => {
      for (const priority of TASK_PRIORITIES) {
        expect(() => assertValidTaskPriority(priority)).not.toThrow();
      }
    });

    it("rejects invalid priority", () => {
      expect(() => assertValidTaskPriority("critical")).toThrow(ContractError);
    });
  });
});

describe("Category-Phase Rules", () => {
  describe("categoryRequiresPhase", () => {
    it("build_strike requires phase", () => {
      expect(categoryRequiresPhase("build_strike")).toBe(true);
    });

    it("other categories do not require phase", () => {
      expect(categoryRequiresPhase("operations")).toBe(false);
      expect(categoryRequiresPhase("admin_responsibility")).toBe(false);
      expect(categoryRequiresPhase("procurement")).toBe(false);
    });
  });

  describe("assertPhaseIfRequired", () => {
    it("throws when build_strike has no phase", () => {
      expect(() => assertPhaseIfRequired("build_strike", null)).toThrow(ContractError);
    });

    it("passes when build_strike has phase", () => {
      expect(() => assertPhaseIfRequired("build_strike", "build_week")).not.toThrow();
    });

    it("passes when other categories have no phase", () => {
      expect(() => assertPhaseIfRequired("operations", null)).not.toThrow();
      expect(() => assertPhaseIfRequired("procurement", null)).not.toThrow();
    });
  });
});

describe("Dependency Validation", () => {
  const completedDep = { id: "1", status: "completed" as const, title: "Done Task" };
  const openDep = { id: "2", status: "open" as const, title: "Open Task" };

  describe("areDependenciesMet", () => {
    it("returns true for empty dependencies", () => {
      expect(areDependenciesMet([])).toBe(true);
    });

    it("returns true when all completed", () => {
      expect(areDependenciesMet([completedDep])).toBe(true);
    });

    it("returns false when any incomplete", () => {
      expect(areDependenciesMet([completedDep, openDep])).toBe(false);
    });
  });

  describe("getBlockingDependencies", () => {
    it("returns empty for all completed", () => {
      expect(getBlockingDependencies([completedDep])).toEqual([]);
    });

    it("returns incomplete dependencies", () => {
      const deps = [completedDep, openDep];
      const blocking = getBlockingDependencies(deps);
      expect(blocking).toHaveLength(1);
      expect(blocking).toContain(openDep);
    });
  });

  describe("assertDependenciesMet", () => {
    it("passes when all complete", () => {
      expect(() => assertDependenciesMet([completedDep])).not.toThrow();
    });

    it("throws when incomplete", () => {
      expect(() => assertDependenciesMet([openDep])).toThrow(ContractError);
    });

    it("uses id as fallback when title is absent (line 248 ?? d.id branch)", () => {
      const noTitleDep = { id: "dep-99", status: "open" as const };
      expect(() => assertDependenciesMet([noTitleDep])).toThrow("dep-99");
    });
  });

  describe("assertNoCircularDependencies", () => {
    it("passes for linear dependencies", () => {
      const map = new Map([
        ["a", ["b"]],
        ["b", ["c"]],
        ["c", []],
      ]);
      expect(() => assertNoCircularDependencies("a", map)).not.toThrow();
    });

    it("throws for self-reference", () => {
      const map = new Map([["a", ["a"]]]);
      expect(() => assertNoCircularDependencies("a", map)).toThrow(ContractError);
    });

    it("throws for indirect cycle", () => {
      const map = new Map([
        ["a", ["b"]],
        ["b", ["c"]],
        ["c", ["a"]],
      ]);
      expect(() => assertNoCircularDependencies("a", map)).toThrow(ContractError);
    });
  });
});

describe("Safety-Critical Tasks", () => {
  describe("assertSafetyCriticalPreconditions", () => {
    it("passes for non-safety-critical tasks", () => {
      const task = { is_safety_critical: false, status: "open" as const };
      const deps = [{ id: "1", status: "open" as const }];
      expect(() => assertSafetyCriticalPreconditions(task, deps)).not.toThrow();
    });

    it("passes for already-completed safety tasks", () => {
      const task = { is_safety_critical: true, status: "completed" as const };
      const deps = [{ id: "1", status: "open" as const }];
      expect(() => assertSafetyCriticalPreconditions(task, deps)).not.toThrow();
    });

    it("throws for open safety task with incomplete deps", () => {
      const task = { is_safety_critical: true, status: "open" as const };
      const deps = [{ id: "1", status: "open" as const, title: "Blocker" }];
      expect(() => assertSafetyCriticalPreconditions(task, deps)).toThrow(ContractError);
    });

    it("passes for open safety task with all deps complete", () => {
      const task = { is_safety_critical: true, status: "open" as const };
      const deps = [{ id: "1", status: "completed" as const }];
      expect(() => assertSafetyCriticalPreconditions(task, deps)).not.toThrow();
    });
  });
});

describe("Mob Tasks", () => {
  describe("getCoordinationLevel", () => {
    it("returns standard for < 4 people", () => {
      expect(getCoordinationLevel(1)).toBe("standard");
      expect(getCoordinationLevel(3)).toBe("standard");
    });

    it("returns mob_required for 4-7 people", () => {
      expect(getCoordinationLevel(4)).toBe("mob_required");
      expect(getCoordinationLevel(7)).toBe("mob_required");
    });

    it("returns full_camp_rally for 8+ people", () => {
      expect(getCoordinationLevel(8)).toBe("full_camp_rally");
      expect(getCoordinationLevel(20)).toBe("full_camp_rally");
    });
  });

  describe("assertValidMinPeople", () => {
    it("accepts valid values", () => {
      expect(() => assertValidMinPeople(1)).not.toThrow();
      expect(() => assertValidMinPeople(10)).not.toThrow();
      expect(() => assertValidMinPeople(50)).not.toThrow();
    });

    it("rejects zero or negative", () => {
      expect(() => assertValidMinPeople(0)).toThrow(ContractError);
      expect(() => assertValidMinPeople(-1)).toThrow(ContractError);
    });

    it("rejects unreasonably high values", () => {
      expect(() => assertValidMinPeople(51)).toThrow(ContractError);
    });

    it("rejects non-integers", () => {
      expect(() => assertValidMinPeople(1.5)).toThrow(ContractError);
    });
  });
});

describe("Task Assignment", () => {
  describe("canAssignTask", () => {
    it("allows assignment for open status", () => {
      expect(canAssignTask("open").allowed).toBe(true);
    });

    it("blocks assignment for cancelled", () => {
      expect(canAssignTask("cancelled").allowed).toBe(false);
    });

    it("blocks assignment for completed", () => {
      expect(canAssignTask("completed").allowed).toBe(false);
    });
  });

  describe("assertCanReassign", () => {
    it("passes for open status", () => {
      expect(() => assertCanReassign("open")).not.toThrow();
    });

    it("throws for non-assignable statuses", () => {
      expect(() => assertCanReassign("cancelled")).toThrow(ContractError);
      expect(() => assertCanReassign("completed")).toThrow(ContractError);
    });
  });
});

describe("Due Date Validation", () => {
  describe("isTaskOverdue", () => {
    it("returns false for no due date", () => {
      expect(isTaskOverdue({ due_date: null, status: "open" })).toBe(false);
    });

    it("returns false for completed tasks", () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      expect(isTaskOverdue({ due_date: yesterday.toISOString(), status: "completed" })).toBe(false);
    });

    it("returns true for past due date on active task", () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      expect(isTaskOverdue({ due_date: yesterday.toISOString().split("T")[0], status: "open" })).toBe(true);
    });

    it("returns false for future due date", () => {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      expect(isTaskOverdue({ due_date: tomorrow.toISOString().split("T")[0], status: "open" })).toBe(false);
    });
  });

  describe("assertDueDateNotPast", () => {
    it("allows null due date", () => {
      expect(() => assertDueDateNotPast(null, true)).not.toThrow();
    });

    it("allows past dates for existing tasks", () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      expect(() => assertDueDateNotPast(yesterday.toISOString().split("T")[0], false)).not.toThrow();
    });

    it("throws for past dates on new tasks", () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      expect(() => assertDueDateNotPast(yesterday.toISOString().split("T")[0], true)).toThrow(ContractError);
    });

    it("allows future dates for new tasks", () => {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      expect(() => assertDueDateNotPast(tomorrow.toISOString().split("T")[0], true)).not.toThrow();
    });
  });

  describe("assertValidEstimatedHours", () => {
    it("allows null", () => {
      expect(() => assertValidEstimatedHours(null)).not.toThrow();
    });

    it("allows positive values", () => {
      expect(() => assertValidEstimatedHours(0.5)).not.toThrow();
      expect(() => assertValidEstimatedHours(8)).not.toThrow();
    });

    it("rejects zero or negative", () => {
      expect(() => assertValidEstimatedHours(0)).toThrow(ContractError);
      expect(() => assertValidEstimatedHours(-1)).toThrow(ContractError);
    });

    it("rejects unreasonably high values", () => {
      expect(() => assertValidEstimatedHours(101)).toThrow(ContractError);
    });
  });
});

describe("Procurement Tasks", () => {
  describe("isProcurementTask", () => {
    it("returns true for procurement category", () => {
      expect(isProcurementTask("procurement")).toBe(true);
    });

    it("returns false for other categories", () => {
      expect(isProcurementTask("build_strike")).toBe(false);
      expect(isProcurementTask("operations")).toBe(false);
    });
  });

  describe("assertValidProcurementTask", () => {
    it("passes for non-procurement tasks", () => {
      const task = { category: "build_strike" as const, assignee_id: null, status: "open" as const };
      expect(() => assertValidProcurementTask(task)).not.toThrow();
    });

    it("passes for open procurement without assignee", () => {
      const task = { category: "procurement" as const, assignee_id: null, status: "open" as const };
      expect(() => assertValidProcurementTask(task)).not.toThrow();
    });

    it("throws for completed procurement without assignee", () => {
      const task = { category: "procurement" as const, assignee_id: null, status: "completed" as const };
      expect(() => assertValidProcurementTask(task)).toThrow(ContractError);
    });

    it("passes for completed procurement with assignee", () => {
      const task = { category: "procurement" as const, assignee_id: "user-123", status: "completed" as const };
      expect(() => assertValidProcurementTask(task)).not.toThrow();
    });
  });

  describe("assertValidBudgetAmount", () => {
    it("allows null", () => {
      expect(() => assertValidBudgetAmount(null)).not.toThrow();
    });

    it("allows zero and positive", () => {
      expect(() => assertValidBudgetAmount(0)).not.toThrow();
      expect(() => assertValidBudgetAmount(500)).not.toThrow();
    });

    it("rejects negative", () => {
      expect(() => assertValidBudgetAmount(-100)).toThrow(ContractError);
    });
  });
});

describe("Admin Responsibilities", () => {
  describe("isAdminResponsibility", () => {
    it("returns true for admin_responsibility category", () => {
      expect(isAdminResponsibility("admin_responsibility")).toBe(true);
    });

    it("returns false for other categories", () => {
      expect(isAdminResponsibility("build_strike")).toBe(false);
    });
  });

  describe("assertValidAdminResponsibility", () => {
    it("passes for non-admin_responsibility tasks", () => {
      const task = { category: "build_strike" as const, assignee_id: null, due_date: null };
      expect(() => assertValidAdminResponsibility(task)).not.toThrow();
    });

    it("throws for admin_responsibility without assignee", () => {
      const task = { category: "admin_responsibility" as const, assignee_id: null, due_date: "2025-01-01" };
      expect(() => assertValidAdminResponsibility(task)).toThrow(ContractError);
    });

    it("throws for admin_responsibility without due date", () => {
      const task = { category: "admin_responsibility" as const, assignee_id: "user-123", due_date: null };
      expect(() => assertValidAdminResponsibility(task)).toThrow(ContractError);
    });

    it("passes for complete admin_responsibility", () => {
      const task = { category: "admin_responsibility" as const, assignee_id: "user-123", due_date: "2025-01-01" };
      expect(() => assertValidAdminResponsibility(task)).not.toThrow();
    });
  });
});

describe("Task Completion", () => {
  describe("canCompleteTask", () => {
    it("allows completing open tasks", () => {
      expect(canCompleteTask({ status: "open" }).allowed).toBe(true);
    });

    it("blocks completing cancelled tasks", () => {
      expect(canCompleteTask({ status: "cancelled" }).allowed).toBe(false);
    });

    it("blocks completing already-completed tasks", () => {
      expect(canCompleteTask({ status: "completed" }).allowed).toBe(false);
    });

    it("blocks safety-critical with incomplete deps", () => {
      const task = {
        status: "open" as const,
        is_safety_critical: true,
        dependencies: [{ id: "1", status: "open" as const, title: "Blocker" }],
      };
      expect(canCompleteTask(task).allowed).toBe(false);
    });

    it("uses id as fallback when dep title absent (line 504 ?? d.id branch)", () => {
      const task = {
        status: "open" as const,
        is_safety_critical: true,
        dependencies: [{ id: "dep-no-title", status: "open" as const }],
      };
      const result = canCompleteTask(task);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("dep-no-title");
    });
  });

  describe("assertCanComplete", () => {
    it("passes for completable tasks", () => {
      expect(() => assertCanComplete({ status: "open" })).not.toThrow();
    });

    it("throws for non-completable tasks", () => {
      expect(() => assertCanComplete({ status: "cancelled" })).toThrow(ContractError);
    });
  });
});

describe("Admin Task Summary", () => {
  describe("calculateTaskCompletionPercentage", () => {
    it("returns 100 for empty tasks", () => {
      expect(calculateTaskCompletionPercentage(0, 0)).toBe(100);
    });

    it("calculates percentage correctly", () => {
      expect(calculateTaskCompletionPercentage(5, 10)).toBe(50);
      expect(calculateTaskCompletionPercentage(3, 4)).toBe(75);
    });
  });

  describe("isAdminOverloaded", () => {
    it("returns false for reasonable workload", () => {
      const summary = {
        assignee_id: "user-1",
        total_tasks: 8,
        completed_tasks: 3,
        overdue_tasks: 0,
        procurement_tasks: 2,
        responsibilities: 3,
      };
      expect(isAdminOverloaded(summary)).toBe(false);
    });

    it("returns true for overloaded admin", () => {
      const summary = {
        assignee_id: "user-1",
        total_tasks: 20,
        completed_tasks: 5,
        overdue_tasks: 3,
        procurement_tasks: 5,
        responsibilities: 5,
      };
      expect(isAdminOverloaded(summary)).toBe(true);
    });

    it("respects custom threshold", () => {
      const summary = {
        assignee_id: "user-1",
        total_tasks: 8,
        completed_tasks: 0,
        overdue_tasks: 0,
        procurement_tasks: 0,
        responsibilities: 0,
      };
      expect(isAdminOverloaded(summary, 5)).toBe(true);
      expect(isAdminOverloaded(summary, 10)).toBe(false);
    });
  });

  describe("assertReasonableWorkload", () => {
    it("returns no warning for reasonable count", () => {
      const result = assertReasonableWorkload(5);
      expect(result.warning).toBe(false);
    });

    it("returns warning for high count", () => {
      const result = assertReasonableWorkload(15);
      expect(result.warning).toBe(true);
      expect(result.message).toContain("15");
    });

    it("respects custom threshold", () => {
      expect(assertReasonableWorkload(8, 10).warning).toBe(false);
      expect(assertReasonableWorkload(10, 10).warning).toBe(true);
    });
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: same-state, valid transitions, id fallbacks, diamond deps
// ---------------------------------------------------------------------------

describe("assertValidTaskStatusTransition — branch coverage", () => {
  // Branch: L49 `if (from === to) return` true side
  it("does not throw when from === to (same-status no-op)", () => {
    for (const status of TASK_STATUSES) {
      expect(() => assertValidTaskStatusTransition(status, status)).not.toThrow();
    }
  });

  // Branch: L51 `!isValidTaskStatusTransition` false side — valid non-same transition
  it("does not throw for a valid non-same-state transition (open -> completed)", () => {
    expect(() => assertValidTaskStatusTransition("open", "completed")).not.toThrow();
  });
});

describe("assertDependenciesMet — branch coverage", () => {
  // Branch: L248 `d.title ?? d.id` right side — blocking dep with no title
  it("uses dep id as name when blocking dependency has no title", () => {
    const depWithoutTitle: { id: string; status: "open" } = { id: "missing-title-dep", status: "open" };
    expect(() => assertDependenciesMet([depWithoutTitle])).toThrow(/missing-title-dep/);
  });
});

describe("assertNoCircularDependencies — branch coverage", () => {
  // Branch: L263 `if (visited.has(id)) return false` true side — diamond-shaped dep graph
  it("handles diamond dependency graphs without throwing (shared dep visited twice)", () => {
    // A depends on B and C; both B and C depend on D — D is visited twice
    const map = new Map([
      ["A", ["B", "C"]],
      ["B", ["D"]],
      ["C", ["D"]],
      ["D", []],
    ]);
    expect(() => assertNoCircularDependencies("A", map)).not.toThrow();
  });

  // Branch: L268 `dependencyMap.get(id) ?? []` right side — leaf node not in map
  it("treats missing map entry as empty deps (leaf node not in map)", () => {
    // B is not in the map; dependencyMap.get("B") returns undefined → ?? [] fires
    const map = new Map([["A", ["B"]]]);
    expect(() => assertNoCircularDependencies("A", map)).not.toThrow();
  });
});

describe("assertSafetyCriticalPreconditions — branch coverage", () => {
  // Branch: L304 `d.title ?? d.id` right side — blocking dep with no title
  it("uses dep id in error message when blocking dep has no title", () => {
    const task = { is_safety_critical: true, status: "open" as const };
    const deps = [{ id: "no-title-dep-id", status: "open" as const }]; // no title field
    expect(() => assertSafetyCriticalPreconditions(task, deps)).toThrow(/no-title-dep-id/);
  });
});

describe("canCompleteTask — branch coverage", () => {
  // Branch: L501 `if (blocking.length > 0)` true side — safety-critical with incomplete deps
  it("returns not allowed for safety-critical task with incomplete deps", () => {
    const task = {
      status: "open" as const,
      is_safety_critical: true,
      dependencies: [{ id: "dep-1", status: "open" as const, title: "Unfinished step" }],
    };
    const result = canCompleteTask(task);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("Unfinished step");
  });

  // Branch: L504 `d.title ?? d.id` right side — safety-critical blocking dep with no title
  it("uses dep id in reason when blocking dep has no title", () => {
    const task = {
      status: "open" as const,
      is_safety_critical: true,
      dependencies: [{ id: "no-title-id", status: "open" as const }],
    };
    const result = canCompleteTask(task);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("no-title-id");
  });

  // Branch: L501 `if (blocking.length > 0)` false side — safety-critical with ALL deps completed
  it("allows completion when safety-critical task has all deps completed (line 501 false branch)", () => {
    const task = {
      status: "open" as const,
      is_safety_critical: true,
      dependencies: [{ id: "dep-1", status: "completed" as const, title: "Already done" }],
    };
    const result = canCompleteTask(task);
    expect(result.allowed).toBe(true);
  });
});

describe("Constants", () => {
  it("has correct statuses", () => {
    expect(TASK_STATUSES).toEqual(["open", "completed", "cancelled"]);
  });

  it("has consistent transition tables", () => {
    for (const status of TASK_STATUSES) {
      expect(TASK_STATUS_TRANSITIONS[status]).toBeDefined();
    }
  });

  it("has priority order for all priorities", () => {
    for (const priority of TASK_PRIORITIES) {
      expect(PRIORITY_ORDER[priority]).toBeDefined();
    }
  });

  it("priority order increases with urgency", () => {
    expect(PRIORITY_ORDER.urgent).toBeGreaterThan(PRIORITY_ORDER.high);
    expect(PRIORITY_ORDER.high).toBeGreaterThan(PRIORITY_ORDER.medium);
    expect(PRIORITY_ORDER.medium).toBeGreaterThan(PRIORITY_ORDER.low);
  });
});
