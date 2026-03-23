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

    it("allows not_started -> in_progress", () => {
      expect(isValidTaskStatusTransition("not_started", "in_progress")).toBe(true);
    });

    it("allows in_progress -> completed", () => {
      expect(isValidTaskStatusTransition("in_progress", "completed")).toBe(true);
    });

    it("allows in_progress -> blocked", () => {
      expect(isValidTaskStatusTransition("in_progress", "blocked")).toBe(true);
    });

    it("allows blocked -> in_progress (unblocked)", () => {
      expect(isValidTaskStatusTransition("blocked", "in_progress")).toBe(true);
    });

    it("allows completed -> in_progress (reopen)", () => {
      expect(isValidTaskStatusTransition("completed", "in_progress")).toBe(true);
    });

    it("blocks skipping to completed from not_started", () => {
      expect(isValidTaskStatusTransition("not_started", "completed")).toBe(false);
    });

    it("blocks any transition from cancelled", () => {
      expect(isValidTaskStatusTransition("cancelled", "not_started")).toBe(false);
      expect(isValidTaskStatusTransition("cancelled", "in_progress")).toBe(false);
    });
  });

  describe("assertValidTaskStatusTransition", () => {
    it("allows null -> any status", () => {
      for (const status of TASK_STATUSES) {
        expect(() => assertValidTaskStatusTransition(null, status)).not.toThrow();
      }
    });

    it("throws for invalid transitions", () => {
      expect(() => assertValidTaskStatusTransition("not_started", "completed")).toThrow(ContractError);
    });
  });

  describe("assertTaskNotCancelled", () => {
    it("allows non-cancelled statuses", () => {
      expect(() => assertTaskNotCancelled("not_started")).not.toThrow();
      expect(() => assertTaskNotCancelled("completed")).not.toThrow();
      expect(() => assertTaskNotCancelled(null)).not.toThrow();
    });

    it("throws for cancelled", () => {
      expect(() => assertTaskNotCancelled("cancelled")).toThrow(ContractError);
    });
  });

  describe("getNextTaskStatuses", () => {
    it("returns correct transitions", () => {
      expect(getNextTaskStatuses("not_started")).toEqual(["in_progress", "cancelled"]);
      expect(getNextTaskStatuses("in_progress")).toEqual(["completed", "blocked", "cancelled"]);
      expect(getNextTaskStatuses("cancelled")).toEqual([]);
    });
  });

  describe("getAllowedTaskStatuses", () => {
    const fallback = ["not_started", "in_progress", "completed", "blocked", "cancelled"] as const;

    it("returns current status plus valid transitions", () => {
      const result = getAllowedTaskStatuses("not_started", fallback);
      expect(result).toEqual(["not_started", "in_progress", "cancelled"]);
    });

    it("includes current status first", () => {
      const result = getAllowedTaskStatuses("in_progress", fallback);
      expect(result[0]).toBe("in_progress");
    });

    it("returns all transitions for in_progress", () => {
      const result = getAllowedTaskStatuses("in_progress", fallback);
      expect(result).toEqual(["in_progress", "completed", "blocked", "cancelled"]);
    });

    it("returns only in_progress for completed (reopen)", () => {
      const result = getAllowedTaskStatuses("completed", fallback);
      expect(result).toEqual(["completed", "in_progress"]);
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
  const inProgressDep = { id: "2", status: "in_progress" as const, title: "WIP Task" };
  const blockedDep = { id: "3", status: "blocked" as const, title: "Blocked Task" };

  describe("areDependenciesMet", () => {
    it("returns true for empty dependencies", () => {
      expect(areDependenciesMet([])).toBe(true);
    });

    it("returns true when all completed", () => {
      expect(areDependenciesMet([completedDep])).toBe(true);
    });

    it("returns false when any incomplete", () => {
      expect(areDependenciesMet([completedDep, inProgressDep])).toBe(false);
    });
  });

  describe("getBlockingDependencies", () => {
    it("returns empty for all completed", () => {
      expect(getBlockingDependencies([completedDep])).toEqual([]);
    });

    it("returns incomplete dependencies", () => {
      const deps = [completedDep, inProgressDep, blockedDep];
      const blocking = getBlockingDependencies(deps);
      expect(blocking).toHaveLength(2);
      expect(blocking).toContain(inProgressDep);
      expect(blocking).toContain(blockedDep);
    });
  });

  describe("assertDependenciesMet", () => {
    it("passes when all complete", () => {
      expect(() => assertDependenciesMet([completedDep])).not.toThrow();
    });

    it("throws when incomplete", () => {
      expect(() => assertDependenciesMet([inProgressDep])).toThrow(ContractError);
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
      const task = { is_safety_critical: false, status: "not_started" as const };
      const deps = [{ id: "1", status: "in_progress" as const }];
      expect(() => assertSafetyCriticalPreconditions(task, deps)).not.toThrow();
    });

    it("passes for already-started safety tasks", () => {
      const task = { is_safety_critical: true, status: "in_progress" as const };
      const deps = [{ id: "1", status: "in_progress" as const }];
      expect(() => assertSafetyCriticalPreconditions(task, deps)).not.toThrow();
    });

    it("throws for safety task with incomplete deps", () => {
      const task = { is_safety_critical: true, status: "not_started" as const };
      const deps = [{ id: "1", status: "in_progress" as const, title: "Blocker" }];
      expect(() => assertSafetyCriticalPreconditions(task, deps)).toThrow(ContractError);
    });

    it("passes for safety task with all deps complete", () => {
      const task = { is_safety_critical: true, status: "not_started" as const };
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
    it("allows assignment for active statuses", () => {
      expect(canAssignTask("not_started").allowed).toBe(true);
      expect(canAssignTask("in_progress").allowed).toBe(true);
      expect(canAssignTask("blocked").allowed).toBe(true);
    });

    it("blocks assignment for cancelled", () => {
      expect(canAssignTask("cancelled").allowed).toBe(false);
    });

    it("blocks assignment for completed", () => {
      expect(canAssignTask("completed").allowed).toBe(false);
    });
  });

  describe("assertCanReassign", () => {
    it("passes for assignable statuses", () => {
      expect(() => assertCanReassign("not_started")).not.toThrow();
      expect(() => assertCanReassign("in_progress")).not.toThrow();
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
      expect(isTaskOverdue({ due_date: null, status: "in_progress" })).toBe(false);
    });

    it("returns false for completed tasks", () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      expect(isTaskOverdue({ due_date: yesterday.toISOString(), status: "completed" })).toBe(false);
    });

    it("returns true for past due date on active task", () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      expect(isTaskOverdue({ due_date: yesterday.toISOString().split("T")[0], status: "in_progress" })).toBe(true);
    });

    it("returns false for future due date", () => {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      expect(isTaskOverdue({ due_date: tomorrow.toISOString().split("T")[0], status: "in_progress" })).toBe(false);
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
      const task = { category: "build_strike" as const, assignee_id: null, status: "in_progress" as const };
      expect(() => assertValidProcurementTask(task)).not.toThrow();
    });

    it("passes for not_started procurement without assignee", () => {
      const task = { category: "procurement" as const, assignee_id: null, status: "not_started" as const };
      expect(() => assertValidProcurementTask(task)).not.toThrow();
    });

    it("throws for started procurement without assignee", () => {
      const task = { category: "procurement" as const, assignee_id: null, status: "in_progress" as const };
      expect(() => assertValidProcurementTask(task)).toThrow(ContractError);
    });

    it("passes for started procurement with assignee", () => {
      const task = { category: "procurement" as const, assignee_id: "user-123", status: "in_progress" as const };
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
    it("allows completing in_progress tasks", () => {
      expect(canCompleteTask({ status: "in_progress" }).allowed).toBe(true);
    });

    it("allows completing blocked tasks", () => {
      expect(canCompleteTask({ status: "blocked" }).allowed).toBe(true);
    });

    it("blocks completing not_started tasks", () => {
      const result = canCompleteTask({ status: "not_started" });
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("started");
    });

    it("blocks completing cancelled tasks", () => {
      expect(canCompleteTask({ status: "cancelled" }).allowed).toBe(false);
    });

    it("blocks completing already-completed tasks", () => {
      expect(canCompleteTask({ status: "completed" }).allowed).toBe(false);
    });

    it("blocks safety-critical with incomplete deps", () => {
      const task = {
        status: "in_progress" as const,
        is_safety_critical: true,
        dependencies: [{ id: "1", status: "in_progress" as const, title: "Blocker" }],
      };
      expect(canCompleteTask(task).allowed).toBe(false);
    });
  });

  describe("assertCanComplete", () => {
    it("passes for completable tasks", () => {
      expect(() => assertCanComplete({ status: "in_progress" })).not.toThrow();
    });

    it("throws for non-completable tasks", () => {
      expect(() => assertCanComplete({ status: "not_started" })).toThrow(ContractError);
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
        blocked_tasks: 0,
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
        blocked_tasks: 2,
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
        blocked_tasks: 0,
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

describe("Constants", () => {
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

// =============================================================================
// ADDITIONAL BRANCH COVERAGE TESTS
// =============================================================================

describe("assertValidTaskStatus — custom allowedSlugs", () => {
  it("accepts status in custom allowed slugs", () => {
    expect(() => assertValidTaskStatus("custom_done", ["not_started", "custom_done"])).not.toThrow();
  });

  it("rejects status not in custom allowed slugs", () => {
    expect(() => assertValidTaskStatus("in_progress", ["not_started", "custom_done"])).toThrow(ContractError);
  });

  it("falls back to TASK_STATUSES when allowedSlugs is empty", () => {
    expect(() => assertValidTaskStatus("in_progress", [])).not.toThrow();
  });
});

describe("areDependenciesMet — custom completedSlug", () => {
  it("uses custom completed slug", () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const deps = [{ id: "1", status: "done" as any, title: "Task" }];
    expect(areDependenciesMet(deps, "done")).toBe(true);
    expect(areDependenciesMet(deps, "completed")).toBe(false);
  });
});

describe("getBlockingDependencies — custom completedSlug", () => {
  it("uses custom completed slug", () => {
    const deps = [
      // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
      { id: "1", status: "done" as any, title: "Task A" },
      // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
      { id: "2", status: "in_progress" as any, title: "Task B" },
    ];
    const blocking = getBlockingDependencies(deps, "done");
    expect(blocking).toHaveLength(1);
    expect(blocking[0].id).toBe("2");
  });
});

describe("assertDependenciesMet — dep without title (fallback to id)", () => {
  it("uses id in error message when title is undefined", () => {
    const deps = [{ id: "dep-123", status: "in_progress" as const }];
    expect(() => assertDependenciesMet(deps)).toThrow("dep-123");
  });
});

describe("assertSafetyCriticalPreconditions — dep without title", () => {
  it("uses id in error message when title is undefined", () => {
    const task = { is_safety_critical: true, status: "not_started" as const };
    const deps = [{ id: "dep-456", status: "in_progress" as const }];
    expect(() => assertSafetyCriticalPreconditions(task, deps)).toThrow("dep-456");
  });

  it("uses custom completedSlug", () => {
    const task = { is_safety_critical: true, status: "not_started" as const };
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const deps = [{ id: "1", status: "done" as any }];
    // Should pass because "done" matches the custom completedSlug
    expect(() => assertSafetyCriticalPreconditions(task, deps, "done")).not.toThrow();
  });
});

describe("assertNoCircularDependencies — node not in dependency map", () => {
  it("handles nodes with no entry in the map (empty deps)", () => {
    const map = new Map([
      ["a", ["b"]],
      // "b" is not in the map at all
    ]);
    expect(() => assertNoCircularDependencies("a", map)).not.toThrow();
  });

  it("handles deeply nested without cycle", () => {
    const map = new Map([
      ["a", ["b"]],
      ["b", ["c"]],
      ["c", ["d"]],
      ["d", []],
    ]);
    expect(() => assertNoCircularDependencies("a", map)).not.toThrow();
  });
});

describe("canCompleteTask — custom completedSlug and cancelledSlug", () => {
  it("uses custom cancelledSlug", () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = canCompleteTask({ status: "cancelled" as any }, "completed", "cancelled");
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("cancelled");
  });

  it("uses custom completedSlug", () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = canCompleteTask({ status: "done" as any }, "done", "void");
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("already completed");
  });

  it("allows completion with custom slugs when status is in_progress", () => {
    const result = canCompleteTask({ status: "in_progress" }, "done", "void");
    expect(result.allowed).toBe(true);
  });

  it("checks safety-critical deps with custom completedSlug", () => {
    const task = {
      status: "in_progress" as const,
      is_safety_critical: true,
      // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
      dependencies: [{ id: "1", status: "done" as any, title: "Dep" }],
    };
    // "done" != default "completed", so deps are blocking
    const result = canCompleteTask(task);
    expect(result.allowed).toBe(false);
  });
});

describe("assertCanComplete — custom slugs", () => {
  it("throws with custom cancelled slug", () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    expect(() => assertCanComplete({ status: "void" as any }, "done", "void")).toThrow(ContractError);
  });
});

describe("isTaskOverdue — custom terminalSlugs", () => {
  it("uses custom terminal slugs", () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    // "done" is terminal, so should not be overdue
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    expect(isTaskOverdue({ due_date: yesterday.toISOString().split("T")[0], status: "done" as any }, ["done"])).toBe(
      false,
    );
    // "in_progress" is not terminal, so should be overdue
    expect(isTaskOverdue({ due_date: yesterday.toISOString().split("T")[0], status: "in_progress" }, ["done"])).toBe(
      true,
    );
  });

  it("returns false for cancelled tasks with default terminal slugs", () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    expect(isTaskOverdue({ due_date: yesterday.toISOString().split("T")[0], status: "cancelled" })).toBe(false);
  });
});

describe("Task Status Transition — same-state early return", () => {
  it("allows same-state task status transition", () => {
    expect(() => assertValidTaskStatusTransition("not_started", "not_started")).not.toThrow();
    expect(() => assertValidTaskStatusTransition("cancelled", "cancelled")).not.toThrow();
  });
});

// =============================================================================
// BRANCH COVERAGE: valid non-same-state transitions and visited node path
// =============================================================================

describe("assertValidTaskStatusTransition — valid non-same-state transition", () => {
  it("does not throw for a valid non-same-state task status transition", () => {
    // Exercises the false branch of `if (!isValidTaskStatusTransition(from, to))`
    expect(() => assertValidTaskStatusTransition("not_started", "in_progress")).not.toThrow();
    expect(() => assertValidTaskStatusTransition("in_progress", "completed")).not.toThrow();
    expect(() => assertValidTaskStatusTransition("blocked", "in_progress")).not.toThrow();
  });
});

describe("assertNoCircularDependencies — visited node short-circuit", () => {
  it("handles diamond dependency graph without false cycle detection", () => {
    // 'a' -> ['b', 'c'], 'b' -> ['d'], 'c' -> ['d'], 'd' -> []
    // When checking 'a', node 'd' is visited via 'b' first, then skipped via 'c'
    // This exercises the `if (visited.has(id)) return false` true branch
    const map = new Map([
      ["a", ["b", "c"]],
      ["b", ["d"]],
      ["c", ["d"]],
      ["d", []],
    ]);
    expect(() => assertNoCircularDependencies("a", map)).not.toThrow();
  });
});

describe("canCompleteTask — safety-critical with all deps completed", () => {
  it("allows completing a safety-critical task when all dependencies are done", () => {
    // Exercises the `if (blocking.length > 0)` false branch inside safety-critical check
    const task = {
      status: "in_progress" as const,
      is_safety_critical: true,
      dependencies: [
        { id: "1", status: "completed" as const, title: "Done dep" },
        { id: "2", status: "completed" as const, title: "Also done" },
      ],
    };
    expect(canCompleteTask(task).allowed).toBe(true);
  });

  it("allows completing a safety-critical task with no dependencies", () => {
    const task = {
      status: "in_progress" as const,
      is_safety_critical: true,
      dependencies: [],
    };
    expect(canCompleteTask(task).allowed).toBe(true);
  });
});
