/**
 * Design by Contract: Task Management
 *
 * Defines state machines and business rules for:
 * - Task status transitions
 * - Task phases and categories (expanded beyond build/strike)
 * - Dependency validation
 * - Admin assignments and responsibilities
 * - Procurement/shopping list rules
 */

import { ContractError, requires } from "./index";

// =============================================================================
// TASK STATUS STATE MACHINE
// =============================================================================

export const TASK_STATUSES = ["open", "completed", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
const TASK_STATUS_SET = new Set<string>(TASK_STATUSES);

export const TASK_TERMINAL_STATUSES: TaskStatus[] = ["completed", "cancelled"];

/**
 * Valid task status transitions
 *
 * open -> completed (work finished)
 * open -> cancelled (abandoned)
 * completed -> open (reopened - needs more work)
 */
export const TASK_STATUS_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  open: ["completed", "cancelled"],
  completed: ["open"], // Can reopen if needed
  cancelled: [], // Terminal - create new task instead
};

/**
 * Check if task status transition is valid.
 *
 * `from` may be a configurable/custom status slug (not one of `TASK_STATUSES`).
 * The static map has no entry for those, so the lookup is guarded rather than
 * allowed to throw a `TypeError` (PLA-1151) — an unknown source has no built-in
 * edges and returns `false`.
 */
/** Narrow a string to the built-in status union without an unchecked cast. */
export function isBuiltInTaskStatus(value: string): value is TaskStatus {
  return TASK_STATUS_SET.has(value);
}

export function isValidTaskStatusTransition(from: string, to: string): boolean {
  if (from === to) return true;
  // Membership in the Set (not a truthiness check on the object index) is what
  // keeps prototype keys like "toString"/"constructor"/"__proto__" from
  // returning an inherited function whose `.includes` is undefined.
  if (!isBuiltInTaskStatus(from)) return false;
  // `to` may be a custom slug; compare as strings against the built-in edges.
  return (TASK_STATUS_TRANSITIONS[from] as readonly string[]).includes(to);
}

export interface TaskStatusTransitionOptions {
  /** Slugs that are terminal (no outgoing transitions). Used to gate custom sources. */
  terminalSlugs?: readonly string[];
}

/**
 * Assert task status transition is valid.
 *
 * Built-in source slugs follow `TASK_STATUS_TRANSITIONS`. A configurable/custom
 * source slug has no configured edges (`task_statuses` carries terminal flags but
 * no transition graph), so any destination is allowed — the caller has already
 * validated it against the allowed slugs — except out of a terminal status.
 */
export function assertValidTaskStatusTransition(
  from: string | null,
  to: string,
  options?: TaskStatusTransitionOptions,
): void {
  if (from === null) return;
  if (from === to) return;

  if (isBuiltInTaskStatus(from)) {
    if (isValidTaskStatusTransition(from, to)) return;
    const allowed = TASK_STATUS_TRANSITIONS[from];
    throw new ContractError(
      `Invalid task status transition from '${from}' to '${to}'. Allowed: ${allowed.join(", ") || "none"}`,
      "precondition",
    );
  }

  const terminalSlugs = options?.terminalSlugs ?? TASK_TERMINAL_STATUSES;
  if (terminalSlugs.includes(from)) {
    throw new ContractError(`Cannot transition out of terminal task status '${from}'`, "precondition");
  }
}

/**
 * Assert task is not cancelled
 */
export function assertTaskNotCancelled(status: TaskStatus | null): void {
  if (status === "cancelled") {
    throw new ContractError("Cannot modify a cancelled task. Create a new task instead.", "precondition");
  }
}

/**
 * Assert valid task status. When allowedSlugs is provided (e.g. from task_statuses table), any slug in the list is valid.
 */
export function assertValidTaskStatus(status: string, allowedSlugs?: readonly string[]): asserts status is TaskStatus {
  const allowed = allowedSlugs?.length ? allowedSlugs : TASK_STATUSES;
  if (!allowed.includes(status)) {
    throw new ContractError(`Invalid task status: ${status}. Must be one of: ${allowed.join(", ")}`, "precondition");
  }
}

/**
 * Get next possible task statuses
 */
export function getNextTaskStatuses(current: TaskStatus): TaskStatus[] {
  return TASK_STATUS_TRANSITIONS[current];
}

/**
 * Get allowed statuses for a task (current + valid transitions).
 * Returns the full fallback list if the current status is unrecognized.
 */
export function getAllowedTaskStatuses(currentStatus: string, fallback: readonly string[]): readonly string[] {
  if (!TASK_STATUS_SET.has(currentStatus)) return fallback;
  const current = currentStatus as TaskStatus;
  return [current, ...TASK_STATUS_TRANSITIONS[current]];
}

// =============================================================================
// TASK PHASES (Event Timeline)
// =============================================================================

export const TASK_PHASES = ["pre_event", "build_week", "burn_week", "strike"] as const;
export type TaskPhase = (typeof TASK_PHASES)[number];
const TASK_PHASE_SET = new Set<string>(TASK_PHASES);

/**
 * Assert valid task phase
 */
export function assertValidTaskPhase(phase: string): asserts phase is TaskPhase {
  if (!TASK_PHASE_SET.has(phase)) {
    throw new ContractError(`Invalid task phase: ${phase}. Must be one of: ${TASK_PHASES.join(", ")}`, "precondition");
  }
}

// =============================================================================
// TASK CATEGORIES (Expanded beyond phases)
// =============================================================================

/**
 * Task categories for different types of work:
 * - build_strike: Physical setup/teardown (uses phases)
 * - operations: During-event tasks (shifts, duties)
 * - admin_responsibility: Pre-season admin tasks (planning, coordination)
 * - procurement: Shopping/purchasing tasks
 * - maintenance: Equipment upkeep
 * - communication: Emails, announcements, coordination
 */
export const TASK_CATEGORIES = [
  "build_strike",
  "operations",
  "admin_responsibility",
  "procurement",
  "maintenance",
  "communication",
] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];
const TASK_CATEGORY_SET = new Set<string>(TASK_CATEGORIES);

/**
 * Assert valid task category
 */
export function assertValidTaskCategory(category: string): asserts category is TaskCategory {
  if (!TASK_CATEGORY_SET.has(category)) {
    throw new ContractError(
      `Invalid task category: ${category}. Must be one of: ${TASK_CATEGORIES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Check if phase is required for category
 * Only build_strike tasks require a specific phase
 */
export function categoryRequiresPhase(category: TaskCategory): boolean {
  return category === "build_strike";
}

/**
 * Assert phase is provided when required
 */
export function assertPhaseIfRequired(category: TaskCategory, phase: TaskPhase | null): void {
  if (categoryRequiresPhase(category) && phase === null) {
    throw new ContractError(`Task category '${category}' requires a phase to be specified`, "precondition");
  }
}

// =============================================================================
// TASK TEAMS
// =============================================================================

export const TASK_TEAMS = [
  "infrastructure",
  "kitchen",
  "power",
  "water",
  "entertainment",
  "logistics",
  "placement",
  "general",
] as const;
export type TaskTeam = (typeof TASK_TEAMS)[number];
const TASK_TEAM_SET = new Set<string>(TASK_TEAMS);

/**
 * Assert valid task team
 */
export function assertValidTaskTeam(team: string): asserts team is TaskTeam {
  if (!TASK_TEAM_SET.has(team)) {
    throw new ContractError(`Invalid task team: ${team}. Must be one of: ${TASK_TEAMS.join(", ")}`, "precondition");
  }
}

// =============================================================================
// TASK PRIORITY
// =============================================================================

export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
const TASK_PRIORITY_SET = new Set<string>(TASK_PRIORITIES);

/**
 * Assert valid task priority
 */
export function assertValidTaskPriority(priority: string): asserts priority is TaskPriority {
  if (!TASK_PRIORITY_SET.has(priority)) {
    throw new ContractError(
      `Invalid task priority: ${priority}. Must be one of: ${TASK_PRIORITIES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Priority order for sorting (higher number = more urgent)
 */
export const PRIORITY_ORDER: Record<TaskPriority, number> = {
  low: 1,
  medium: 2,
  high: 3,
  urgent: 4,
};

// =============================================================================
// DEPENDENCY VALIDATION
// =============================================================================

export interface TaskDependency {
  id: string;
  /** Task status, or null when the dependency row was not found (e.g. deleted). */
  status: TaskStatus | null;
  title?: string;
}

/**
 * Check if all dependencies are completed.
 * completedSlug: slug that means "completed" (default "completed", from task_statuses.is_completed when configurable).
 */
export function areDependenciesMet(dependencies: TaskDependency[], completedSlug = "completed"): boolean {
  return dependencies.every((dep) => dep.status === completedSlug);
}

/**
 * Get blocking dependencies (not completed).
 */
export function getBlockingDependencies(dependencies: TaskDependency[], completedSlug = "completed"): TaskDependency[] {
  return dependencies.filter((dep) => dep.status !== completedSlug);
}

/**
 * Assert dependencies are met before starting task.
 */
export function assertDependenciesMet(dependencies: TaskDependency[], completedSlug = "completed"): void {
  const blocking = getBlockingDependencies(dependencies, completedSlug);
  if (blocking.length > 0) {
    const blockingNames = blocking.map((d) => d.title ?? d.id).join(", ");
    throw new ContractError(`Cannot start task: blocked by incomplete dependencies: ${blockingNames}`, "precondition");
  }
}

/**
 * Assert no circular dependencies
 * Takes a map of task ID -> dependency IDs
 */
export function assertNoCircularDependencies(taskId: string, dependencyMap: Map<string, string[]>): void {
  const visited = new Set<string>();
  const stack = new Set<string>();

  function hasCycle(id: string): boolean {
    if (stack.has(id)) return true;
    if (visited.has(id)) return false;

    visited.add(id);
    stack.add(id);

    const deps = dependencyMap.get(id) ?? [];
    for (const dep of deps) {
      if (hasCycle(dep)) return true;
    }

    stack.delete(id);
    return false;
  }

  if (hasCycle(taskId)) {
    throw new ContractError(
      "Circular dependency detected. A task cannot depend on itself directly or indirectly.",
      "invariant",
    );
  }
}

// =============================================================================
// SAFETY-CRITICAL TASKS
// =============================================================================

/**
 * Assert safety-critical task has dependencies properly configured.
 */
export function assertSafetyCriticalPreconditions(
  task: { is_safety_critical: boolean; status: TaskStatus },
  dependencies: TaskDependency[],
  completedSlug = "completed",
): void {
  if (!task.is_safety_critical) return;
  if (task.status !== "open") return;

  const blocking = getBlockingDependencies(dependencies, completedSlug);
  if (blocking.length > 0) {
    throw new ContractError(
      "Safety-critical task cannot start until all dependencies are completed. " +
        `Blocking: ${blocking.map((d) => d.title ?? d.id).join(", ")}`,
      "precondition",
    );
  }
}

// =============================================================================
// MOB TASKS (Multiple People Required)
// =============================================================================

/**
 * Coordination levels based on number of people required
 */
export type CoordinationLevel = "standard" | "mob_required" | "full_camp_rally";

/**
 * Get coordination level for a task
 */
export function getCoordinationLevel(minPeopleRequired: number): CoordinationLevel {
  if (minPeopleRequired >= 8) return "full_camp_rally";
  if (minPeopleRequired >= 4) return "mob_required";
  return "standard";
}

/**
 * Assert min people required is valid
 */
export function assertValidMinPeople(minPeople: number): void {
  requires(Number.isInteger(minPeople), "Minimum people required must be an integer");
  requires(minPeople >= 1, "At least 1 person is required for any task");
  requires(minPeople <= 50, "Minimum people required seems unreasonably high (max 50)");
}

// =============================================================================
// TASK ASSIGNMENT RULES
// =============================================================================

/**
 * Check if task can be assigned to someone
 */
export function canAssignTask(status: TaskStatus): { allowed: boolean; reason?: string } {
  if (status === "cancelled") {
    return { allowed: false, reason: "Cannot assign a cancelled task" };
  }
  if (status === "completed") {
    return { allowed: false, reason: "Task is already completed" };
  }
  return { allowed: true };
}

/**
 * Assert task can be reassigned
 */
export function assertCanReassign(status: TaskStatus): void {
  const check = canAssignTask(status);
  if (!check.allowed) {
    throw new ContractError(check.reason ?? "Cannot reassign task", "precondition");
  }
}

// =============================================================================
// DUE DATE VALIDATION
// =============================================================================

/**
 * Check if task is overdue.
 * terminalSlugs: status slugs that mean task is done (default completed + cancelled).
 */
export function isTaskOverdue(
  task: { due_date: string | null; status: TaskStatus },
  terminalSlugs: readonly string[] = TASK_TERMINAL_STATUSES,
): boolean {
  if (!task.due_date) return false;
  if (terminalSlugs.includes(task.status)) return false;

  const dueDate = new Date(task.due_date);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return dueDate < today;
}

/**
 * Assert due date is not in the past for new tasks
 */
export function assertDueDateNotPast(dueDate: string | null, isNewTask: boolean): void {
  if (!dueDate) return;
  if (!isNewTask) return; // Allow past dates for existing tasks

  const due = new Date(dueDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (due < today) {
    throw new ContractError("Due date cannot be in the past for new tasks", "precondition");
  }
}

/**
 * Assert estimated hours is valid
 */
export function assertValidEstimatedHours(hours: number | null): void {
  if (hours === null) return;
  requires(hours > 0, "Estimated hours must be positive");
  requires(hours <= 100, "Estimated hours seems unreasonably high (max 100)");
}

// =============================================================================
// PROCUREMENT/SHOPPING TASK RULES
// =============================================================================

export interface ProcurementTask {
  category: TaskCategory;
  assignee_id: string | null;
  status: TaskStatus;
  linked_inventory_ids?: string[];
  budget_amount?: number | null;
}

/**
 * Check if task is a procurement task
 */
export function isProcurementTask(category: TaskCategory): boolean {
  return category === "procurement";
}

/**
 * Assert procurement task has required fields
 */
export function assertValidProcurementTask(task: ProcurementTask): void {
  if (!isProcurementTask(task.category)) return;

  // Procurement tasks should have an assignee (who's buying)
  if (task.status !== "open" && task.assignee_id === null) {
    throw new ContractError("Procurement tasks must have an assignee before starting", "precondition");
  }
}

/**
 * Assert budget amount is valid for procurement
 */
export function assertValidBudgetAmount(amount: number | null): void {
  if (amount === null) return;
  requires(amount >= 0, "Budget amount cannot be negative");
}

// =============================================================================
// ADMIN RESPONSIBILITY RULES
// =============================================================================

export interface AdminResponsibility {
  category: TaskCategory;
  assignee_id: string | null;
  due_date: string | null;
}

/**
 * Check if task is an admin responsibility
 */
export function isAdminResponsibility(category: TaskCategory): boolean {
  return category === "admin_responsibility";
}

/**
 * Assert admin responsibility has required fields
 */
export function assertValidAdminResponsibility(task: AdminResponsibility): void {
  if (!isAdminResponsibility(task.category)) return;

  // Admin responsibilities should have an owner
  if (task.assignee_id === null) {
    throw new ContractError("Admin responsibility tasks must have an assignee", "precondition");
  }

  // Admin responsibilities should have a due date
  if (task.due_date === null) {
    throw new ContractError("Admin responsibility tasks should have a due date", "precondition");
  }
}

// =============================================================================
// TASK COMPLETION RULES
// =============================================================================

/**
 * Check if task can be marked complete.
 * Both status slugs (completed/cancelled) are configurable so
 * callers with non-default workflows can keep the rule consistent.
 */
export function canCompleteTask(
  task: {
    status: TaskStatus;
    is_safety_critical?: boolean;
    dependencies?: TaskDependency[];
  },
  completedSlug = "completed",
  cancelledSlug = "cancelled",
): { allowed: boolean; reason?: string } {
  if (task.status === cancelledSlug) {
    return { allowed: false, reason: "Cannot complete a cancelled task" };
  }
  if (task.status === completedSlug) {
    return { allowed: false, reason: "Task is already completed" };
  }

  if (task.is_safety_critical && task.dependencies) {
    const blocking = getBlockingDependencies(task.dependencies, completedSlug);
    if (blocking.length > 0) {
      return {
        allowed: false,
        reason: `Safety-critical task has incomplete dependencies: ${blocking.map((d) => d.title ?? d.id).join(", ")}`,
      };
    }
  }

  return { allowed: true };
}

/**
 * Assert task can be completed.
 */
export function assertCanComplete(
  task: {
    status: TaskStatus;
    is_safety_critical?: boolean;
    dependencies?: TaskDependency[];
  },
  completedSlug = "completed",
  cancelledSlug = "cancelled",
): void {
  const check = canCompleteTask(task, completedSlug, cancelledSlug);
  if (!check.allowed) {
    throw new ContractError(check.reason ?? "Cannot complete task", "precondition");
  }
}

// =============================================================================
// PER-ADMIN TASK SUMMARY
// =============================================================================

export interface AdminTaskSummary {
  assignee_id: string;
  total_tasks: number;
  completed_tasks: number;
  overdue_tasks: number;
  blocked_tasks: number;
  procurement_tasks: number;
  responsibilities: number;
}

/**
 * Calculate completion percentage
 */
export function calculateTaskCompletionPercentage(completed: number, total: number): number {
  if (total === 0) return 100;
  return Math.round((completed / total) * 100);
}

/**
 * Check if admin is overloaded (too many active tasks)
 */
export function isAdminOverloaded(summary: AdminTaskSummary, threshold = 10): boolean {
  const activeTasks = summary.total_tasks - summary.completed_tasks;
  return activeTasks > threshold;
}

/**
 * Assert task distribution is reasonable before assigning
 */
export function assertReasonableWorkload(
  currentTaskCount: number,
  maxRecommended = 15,
): { warning: boolean; message?: string } {
  if (currentTaskCount >= maxRecommended) {
    return {
      warning: true,
      message: `Admin already has ${currentTaskCount} active tasks. Consider distributing to others.`,
    };
  }
  return { warning: false };
}
