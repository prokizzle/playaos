/**
 * Summer camp task categories, signup state machine, skills, and eligibility.
 */

import { ContractError, requires } from "../index";

// =============================================================================
// TASK SIGNUP STATE MACHINE
// =============================================================================

export const TASK_SIGNUP_STATUSES = ["signed_up", "completed", "no_show"] as const;
export type TaskSignupStatus = (typeof TASK_SIGNUP_STATUSES)[number];

export const TASK_SIGNUP_TERMINAL_STATUSES: TaskSignupStatus[] = ["completed", "no_show"];

/**
 * Valid task signup transitions
 */
export const TASK_SIGNUP_TRANSITIONS: Record<TaskSignupStatus, TaskSignupStatus[]> = {
  signed_up: ["completed", "no_show"],
  completed: [], // Terminal
  no_show: ["signed_up"], // Can re-signup if no-showed (forgiveness)
};

/**
 * Check if task signup transition is valid
 */
export function isValidTaskSignupTransition(from: TaskSignupStatus, to: TaskSignupStatus): boolean {
  if (from === to) return true;
  return TASK_SIGNUP_TRANSITIONS[from].includes(to);
}

/**
 * Assert task signup transition is valid
 */
export function assertValidTaskSignupTransition(from: TaskSignupStatus | null, to: TaskSignupStatus): void {
  if (from === null) return;
  if (from === to) return;

  if (!isValidTaskSignupTransition(from, to)) {
    throw new ContractError(`Invalid task signup transition from '${from}' to '${to}'`, "precondition");
  }
}

/**
 * Assert valid task signup status
 */
export function assertValidTaskSignupStatus(status: string): asserts status is TaskSignupStatus {
  if (!TASK_SIGNUP_STATUSES.includes(status as TaskSignupStatus)) {
    throw new ContractError(
      `Invalid task signup status: ${status}. Must be one of: ${TASK_SIGNUP_STATUSES.join(", ")}`,
      "precondition",
    );
  }
}

// =============================================================================
// SUMMER CAMP TASK CATEGORIES
// =============================================================================

/**
 * Summer camp specific task categories
 * These are distinct from build/strike tasks
 */
export const SUMMER_CAMP_TASK_CATEGORIES = [
  "inventory_count", // Counting items in containers
  "inventory_sort", // Sorting and organizing items
  "inventory_repair", // Fixing broken items
  "container_unpack", // Unpacking containers
  "container_repack", // Repacking containers
  "welding", // Welding projects
  "building", // Construction projects
  "cleaning", // Cleaning items/containers
  "planning", // Planning and coordination
  "other",
] as const;
export type SummerCampTaskCategory = (typeof SUMMER_CAMP_TASK_CATEGORIES)[number];

/**
 * Assert valid summer camp task category
 */
export function assertValidSummerCampTaskCategory(category: string): asserts category is SummerCampTaskCategory {
  if (!SUMMER_CAMP_TASK_CATEGORIES.includes(category as SummerCampTaskCategory)) {
    throw new ContractError(
      `Invalid summer camp task category: ${category}. Must be one of: ${SUMMER_CAMP_TASK_CATEGORIES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Check if category is inventory-related
 */
export function isInventoryTask(category: SummerCampTaskCategory): boolean {
  return ["inventory_count", "inventory_sort", "inventory_repair", "container_unpack", "container_repack"].includes(
    category,
  );
}

// =============================================================================
// REQUIRED SKILLS
// =============================================================================

export const REQUIRED_SKILLS = [
  "welding",
  "power_tools",
  "electrical",
  "plumbing",
  "carpentry",
  "heavy_lifting",
  "organization",
  "inventory_management",
  "forklift",
  "driving",
] as const;
export type RequiredSkill = (typeof REQUIRED_SKILLS)[number];

/**
 * Assert valid required skill
 */
export function assertValidRequiredSkill(skill: string): asserts skill is RequiredSkill {
  if (!REQUIRED_SKILLS.includes(skill as RequiredSkill)) {
    throw new ContractError(
      `Invalid required skill: ${skill}. Must be one of: ${REQUIRED_SKILLS.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Assert all skills in array are valid
 */
export function assertValidRequiredSkills(skills: string[]): asserts skills is RequiredSkill[] {
  for (const skill of skills) {
    assertValidRequiredSkill(skill);
  }
}

// =============================================================================
// TASK SIGNUP VALIDATION
// =============================================================================

/**
 * Check if user can sign up for task
 */
export function canSignUpForTask(
  currentSignups: number,
  maxSignups: number | null,
  userAlreadySignedUp: boolean,
): { allowed: boolean; reason?: string } {
  if (userAlreadySignedUp) {
    return { allowed: false, reason: "Already signed up for this task" };
  }
  if (maxSignups !== null && currentSignups >= maxSignups) {
    return { allowed: false, reason: `Task is full (${maxSignups} max signups)` };
  }
  return { allowed: true };
}

/**
 * Assert user can sign up for task
 */
export function assertCanSignUpForTask(
  currentSignups: number,
  maxSignups: number | null,
  userAlreadySignedUp: boolean,
): void {
  const check = canSignUpForTask(currentSignups, maxSignups, userAlreadySignedUp);
  if (!check.allowed) {
    throw new ContractError(check.reason ?? "Cannot sign up for task", "precondition");
  }
}

/**
 * Check if user has required skills for task
 */
export function hasRequiredSkills(userSkills: RequiredSkill[], taskRequiredSkills: RequiredSkill[]): boolean {
  if (taskRequiredSkills.length === 0) return true;
  return taskRequiredSkills.every((required) => userSkills.includes(required));
}

/**
 * Get missing skills for task
 */
export function getMissingSkills(userSkills: RequiredSkill[], taskRequiredSkills: RequiredSkill[]): RequiredSkill[] {
  return taskRequiredSkills.filter((required) => !userSkills.includes(required));
}

/**
 * Assert estimated hours is valid for summer camp task
 */
export function assertValidSummerCampEstimatedHours(hours: number | null): void {
  if (hours === null) return;
  requires(hours > 0, "Estimated hours must be positive");
  requires(hours <= 24, "Estimated hours cannot exceed 24 for a single task");
}
